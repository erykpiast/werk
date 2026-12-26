/**
 * The replay set and the comparison of pipeline variants — #ms-replay. Pure: the caller reads
 * the files, the board and git; this holds the rules.
 *
 * - The replay set is 10 to 20 finished tickets, each frozen with its ticket text, its spec, its
 *   held-out steps, the decision log up to one line, and its starting commit: the main-line
 *   commit before the ticket merged.
 * - A variant is a named set of the settings a build already takes (#ms-replay: "for example a
 *   different model per stage" — the build takes no model setting, so a variant holds only the
 *   limits it does take).
 * - A replay attempt builds one ticket once under one variant, from its starting commit, and
 *   never merges. Its record in the pipeline log carries its cost (#ms-cost), its fails by cause
 *   (#ms-fail) and its escapes against the held-out set (#ms-outcome-escape).
 * - The comparison folds two variants' attempts into cost, fails by cause and escapes, each as
 *   a spread across attempts, never as a mean alone.
 */
import type { Cause } from './build-prompt.ts'
import type { BuildEnd } from './board.ts'
import { addTokens, ZERO_TOKENS, type Tokens } from './cost.ts'
import { failReport } from './fails.ts'
import { stageOf } from './measures.ts'
import { foldPasses, type BuildStepEnded, type PipelineEvent } from './pipeline.ts'
import type { StepVerdict } from './heldout-text.ts'

/** The card's bounds: a smaller set says little, a larger one costs more than it tells. */
export const MIN_SET = 10
export const MAX_SET = 20
/** One agent run varies a lot from one try to the next, so each ticket builds at least 3 times. */
export const MIN_ATTEMPTS = 3

/** The settings of a build that a variant may change. Each is a limit `werk run` already takes
 *  as a flag; `finalGates` names the final reviews a build already runs. */
export type VariantSettings = {
  cap: number
  passTimeoutSec: number
  silenceSec: number
  checkTimeoutSec: number
  progressSec: number
  classifyTimeoutSec: number
  inflightSec: number
  asks: boolean
  /** The money one ticket may spend across its builds. Unset: the build's own default. */
  moneyCeilingUsd?: number
  /** The final reviews, by name. Unset: the build's own default. */
  finalGates?: FinalGateName[]
}

export const FINAL_GATE_NAMES = ['review', 'visual'] as const
export type FinalGateName = (typeof FINAL_GATE_NAMES)[number]

/** The values `werk run` starts a build with. */
export const DEFAULT_SETTINGS: VariantSettings = {
  cap: 10,
  passTimeoutSec: 600,
  silenceSec: 60,
  checkTimeoutSec: 300,
  progressSec: 300,
  classifyTimeoutSec: 60,
  inflightSec: 60,
  asks: true,
}

export type Variant = { name: string; settings: VariantSettings; at: string }

const NUMBER_FLAGS: Record<string, keyof VariantSettings> = {
  cap: 'cap',
  'pass-timeout': 'passTimeoutSec',
  silence: 'silenceSec',
  'check-timeout': 'checkTimeoutSec',
  progress: 'progressSec',
  'classify-timeout': 'classifyTimeoutSec',
  inflight: 'inflightSec',
  'money-ceiling': 'moneyCeilingUsd',
}

/** The flags a variant takes, for the usage line. */
export const VARIANT_FLAGS = [
  ...Object.keys(NUMBER_FLAGS).map((f) => `--${f} n`),
  '--no-asks',
  `--final ${FINAL_GATE_NAMES.join(',')}|none`,
]

/** A variant's settings from its flags, over the defaults. Refuses a flag it does not know and a
 *  value that is not a positive number, so a typo never becomes a silent default. */
export function parseVariant(flags: Record<string, string | true>): VariantSettings {
  const out: VariantSettings = { ...DEFAULT_SETTINGS }
  for (const [flag, value] of Object.entries(flags)) {
    if (flag === 'no-asks') {
      out.asks = false
      continue
    }
    if (flag === 'final') {
      const names = String(value === true ? '' : value)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      if (names.length === 1 && names[0] === 'none') {
        out.finalGates = []
        continue
      }
      const bad = names.filter((n) => !(FINAL_GATE_NAMES as readonly string[]).includes(n))
      if (!names.length || bad.length) throw new Error(`--final takes ${FINAL_GATE_NAMES.join(', ')} or none, not "${value}"`)
      out.finalGates = [...new Set(names)] as FinalGateName[]
      continue
    }
    const key = NUMBER_FLAGS[flag]
    if (!key) throw new Error(`a variant does not take --${flag}; it takes ${VARIANT_FLAGS.join(' ')}`)
    const n = Number(value)
    if (value === true || !Number.isFinite(n) || n <= 0) throw new Error(`--${flag} needs a positive number, not "${value}"`)
    ;(out as Record<string, unknown>)[key] = key === 'cap' ? Math.min(10, Math.floor(n)) : n
  }
  return out
}

/** The settings that differ from the defaults, as flags, for a list line. */
export function settingsText(s: VariantSettings): string {
  const parts: string[] = []
  for (const [flag, key] of Object.entries(NUMBER_FLAGS)) {
    if (s[key] !== undefined && s[key] !== DEFAULT_SETTINGS[key]) parts.push(`--${flag} ${s[key]}`)
  }
  if (!s.asks) parts.push('--no-asks')
  if (s.finalGates) parts.push(`--final ${s.finalGates.length ? s.finalGates.join(',') : 'none'}`)
  return parts.length ? parts.join(' ') : '(defaults)'
}

/** One ticket of the replay set, frozen when it joined the set. */
export type ReplayTicket = {
  ticket: string
  run: string
  title: string
  /** Where the ticket was read: `board`, or the archived run folder it came from. */
  source: string
  /** The main-line commit before the ticket merged: every attempt starts here. */
  start: string
  /** The commit the main line moved to when the ticket merged. */
  merge: string
  /** Every attempt reads the decision log up to this line, so a later map change does not move the experiment. */
  logSeq: number
  /** The ticket's file, word for word. */
  text: string
  spec?: string
  followUpOf?: string
  /** The held-out steps files of the ticket and of its run's tickets that merged before it, by
   *  ticket number: the held-out set an attempt's result is checked against. */
  steps: Record<string, string>
  /** Spec stories the ticket delivers: its size (#ms-trend-size). */
  size: number
  at: string
}

export type ReplaySet = { tickets: ReplayTicket[] }

/** The set with one more ticket. Refuses a ticket already in it and a set at its upper bound. */
export function addToSet(set: ReplaySet, t: ReplayTicket): ReplaySet {
  if (set.tickets.some((x) => x.ticket === t.ticket)) throw new Error(`${t.ticket} is in the replay set already`)
  if (set.tickets.length >= MAX_SET) throw new Error(`the replay set holds ${MAX_SET} tickets, its upper bound; drop one first`)
  return { tickets: [...set.tickets, t] }
}

export function dropFromSet(set: ReplaySet, ticket: string): ReplaySet {
  if (!set.tickets.some((x) => x.ticket === ticket)) throw new Error(`${ticket} is not in the replay set`)
  return { tickets: set.tickets.filter((x) => x.ticket !== ticket) }
}

/** Why the set cannot run yet, or undefined when its size is within the card's bounds. */
export function setRefusal(set: ReplaySet): string | undefined {
  const n = set.tickets.length
  if (n < MIN_SET) return `the replay set holds ${n} ticket${n === 1 ? '' : 's'}; a replay needs ${MIN_SET} to ${MAX_SET}`
  if (n > MAX_SET) return `the replay set holds ${n} tickets; a replay needs ${MIN_SET} to ${MAX_SET}`
  return undefined
}

/** One commit on the main line's first-parent chain, from the merge commit back. `own`: its
 *  message names the ticket. */
export type ChainCommit = { sha: string; parents: number; own: boolean }

/** The starting commit of a ticket from the first-parent chain of its merge commit. A merge
 *  commit's first parent is the main line before it. A fast-forward has no merge commit, so the
 *  start is the newest commit on the chain that is not the ticket's own. */
export function startOf(chain: ChainCommit[]): string | undefined {
  if (!chain.length) return undefined
  if (chain[0].parents >= 2) return chain[1]?.sha
  return chain.find((c) => !c.own)?.sha
}

export function renderSet(set: ReplaySet): string[] {
  if (!set.tickets.length) return [`The replay set is empty. It needs ${MIN_SET} to ${MAX_SET} finished tickets.`]
  const width = Math.max(...set.tickets.map((t) => t.ticket.length))
  const refusal = setRefusal(set)
  return [
    `${set.tickets.length} tickets in the replay set${refusal ? ` (${refusal})` : ''}`,
    ...set.tickets.map(
      (t) =>
        `  ${t.ticket.padEnd(width)}  ${t.start.slice(0, 10)}  ${String(t.size).padStart(2)} stories  ${Object.keys(t.steps).length} steps files  ${t.title}`,
    ),
  ]
}

/** What an attempt found against the held-out set. Null in the record when the attempt did not
 *  end green: there is no candidate to check, and its failure shows in its fails instead. */
export type AttemptEscapes = {
  /** Red steps: each one is an escape found in the held-out set. */
  heldout: number
  failed: string[]
  /** Steps the binder could not run: neither red nor green (#val-heldout-notrun). */
  notRun: number
}

/** The record of one replay attempt, one line of the pipeline log. */
export type ReplayAttempt = {
  replay: string
  variant: string
  settings: VariantSettings
  ticket: string
  attempt: number
  start: string
  build: string
  result: BuildEnd | 'refused'
  passes: number
  /** The candidate the attempt ended on, when it ended green. */
  commit?: string
  costUsd: number
  tokens: Tokens
  /** Dollars per stage of the attempt's sessions (#ms-cost: at the finest grain). */
  stages: Record<string, number>
  ms: number
  fails: number
  byCause: Partial<Record<Cause, number>>
  escapes: AttemptEscapes | null
  error?: string
  /** The folder that keeps the attempt's map copy, board, pipeline log and transcripts. */
  dir: string
}

export type AttemptInput = Omit<ReplayAttempt, 'costUsd' | 'tokens' | 'stages' | 'fails' | 'byCause' | 'escapes'> & {
  /** The attempt's own pipeline log. */
  events: PipelineEvent[]
  /** The held-out run on the candidate, when it ended green. */
  verdicts?: StepVerdict[]
}

/** An attempt's record from its own pipeline log and its held-out verdicts. */
export function attemptRecord(i: AttemptInput): ReplayAttempt {
  const { events, verdicts, ...rest } = i
  let costUsd = 0
  let tokens: Tokens = ZERO_TOKENS
  const stages: Record<string, number> = {}
  for (const e of events) {
    if (e.type !== 'step.ended') continue
    const p = e.payload as BuildStepEnded
    if (p.step !== 'session') continue
    const usd = p.costUsd ?? 0
    costUsd += usd
    if (p.tokens) tokens = addTokens(tokens, p.tokens)
    const stage = stageOf(p.name ?? 'session')
    stages[stage] = (stages[stage] ?? 0) + usd
  }
  const report = failReport(foldPasses(events))
  const failed = (verdicts ?? []).filter((v) => v.result === 'fail').map((v) => v.id)
  const escapes =
    i.result === 'green' && verdicts
      ? { heldout: failed.length, failed, notRun: verdicts.filter((v) => v.result === 'binder-error' || v.result === 'unbuilt').length }
      : null
  return { ...rest, costUsd, tokens, stages, fails: report.fails.length, byCause: report.byCause, escapes }
}

/** A distribution across attempts: the card's shape, median, 90th percentile and maximum, with
 *  the minimum so the spread shows. */
export type Spread = { n: number; min: number; median: number; p90: number; max: number }

export function spread(values: number[]): Spread {
  if (!values.length) return { n: 0, min: 0, median: 0, p90: 0, max: 0 }
  const s = [...values].sort((a, b) => a - b)
  const at = (q: number) => s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)]
  return { n: s.length, min: s[0], median: at(0.5), p90: at(0.9), max: s[s.length - 1] }
}

export type Measures = {
  attempts: number
  green: number
  cost: Spread
  passes: Spread
  fails: Spread
  /** Fails by cause, summed over the attempts. */
  byCause: Partial<Record<Cause, number>>
  /** Escapes per green attempt. */
  escapes: Spread
  escapesTotal: number
}

export type VariantSide = Measures & {
  variant: string
  /** The replay runs the attempts came from. */
  replays: string[]
  settings: VariantSettings | undefined
  /** The attempts did not all run with the same settings: the variant changed between runs. */
  settingsDiffer: boolean
}

export type TicketRow = { ticket: string; a: Measures | null; b: Measures | null; aFew: boolean; bFew: boolean }

export type Comparison = {
  a: VariantSide
  b: VariantSide
  /** Only the tickets both variants built are compared; the rest are named here. */
  tickets: TicketRow[]
  onlyA: string[]
  onlyB: string[]
}

function measure(list: ReplayAttempt[]): Measures {
  const byCause: Partial<Record<Cause, number>> = {}
  for (const r of list) for (const [c, n] of Object.entries(r.byCause) as [Cause, number][]) byCause[c] = (byCause[c] ?? 0) + n
  const green = list.filter((r) => r.escapes)
  return {
    attempts: list.length,
    green: list.filter((r) => r.result === 'green').length,
    cost: spread(list.map((r) => r.costUsd)),
    passes: spread(list.map((r) => r.passes)),
    fails: spread(list.map((r) => r.fails)),
    byCause,
    escapes: spread(green.map((r) => r.escapes!.heldout)),
    escapesTotal: green.reduce((n, r) => n + r.escapes!.heldout, 0),
  }
}

/** Every replay attempt in a pipeline log. */
export function replayAttempts(events: PipelineEvent[]): ReplayAttempt[] {
  return events.flatMap((e) => (e.type === 'replay.attempt' ? [e.payload as ReplayAttempt] : []))
}

/**
 * Two variants' attempts side by side. Both summaries count only the tickets both variants
 * built, so a ticket that one variant skipped cannot move the difference. `replays` limits the
 * attempts to those replay runs.
 */
export function compareReplays(events: PipelineEvent[], a: string, b: string, o: { replays?: string[] } = {}): Comparison {
  // A stopped attempt was cut off by a person and a refused one never built: neither is evidence about the variant.
  const all = replayAttempts(events).filter(
    (r) => r.result !== 'stopped' && r.result !== 'refused' && (!o.replays?.length || o.replays.includes(r.replay)),
  )
  const of = (v: string) => all.filter((r) => r.variant === v)
  const listA = of(a)
  const listB = of(b)
  const ticketsA = new Set(listA.map((r) => r.ticket))
  const ticketsB = new Set(listB.map((r) => r.ticket))
  const both = [...ticketsA].filter((t) => ticketsB.has(t)).sort()
  const side = (v: string, list: ReplayAttempt[]): VariantSide => {
    const kept = list.filter((r) => ticketsA.has(r.ticket) && ticketsB.has(r.ticket))
    const prints = new Set(list.map((r) => JSON.stringify(r.settings)))
    return {
      variant: v,
      ...measure(kept),
      replays: [...new Set(list.map((r) => r.replay))].sort(),
      settings: list.at(-1)?.settings,
      settingsDiffer: prints.size > 1,
    }
  }
  const row = (list: ReplayAttempt[], t: string) => {
    const mine = list.filter((r) => r.ticket === t)
    return mine.length ? measure(mine) : null
  }
  return {
    a: side(a, listA),
    b: side(b, listB),
    tickets: both.map((t) => {
      const ra = row(listA, t)
      const rb = row(listB, t)
      return { ticket: t, a: ra, b: rb, aFew: (ra?.attempts ?? 0) < MIN_ATTEMPTS, bFew: (rb?.attempts ?? 0) < MIN_ATTEMPTS }
    }),
    onlyA: [...ticketsA].filter((t) => !ticketsB.has(t)).sort(),
    onlyB: [...ticketsB].filter((t) => !ticketsA.has(t)).sort(),
  }
}

const CAUSE_ORDER: Cause[] = [
  'builder-error',
  'spec-gap',
  'false-finding',
  'test-wrong',
  'flaky-check',
  'check-infra',
  'conflict',
  'unknown',
]

const usd = (n: number) => `$${n.toFixed(2)}`
const spreadText = (s: Spread, f: (n: number) => string = String) =>
  s.n ? `median ${f(s.median)}, p90 ${f(s.p90)}, range ${f(s.min)}–${f(s.max)}` : 'none'
const causesText = (c: Partial<Record<Cause, number>>) =>
  CAUSE_ORDER.filter((k) => c[k])
    .map((k) => `${k} ${c[k]}`)
    .join(', ') || 'none'

export function renderComparison(c: Comparison): string[] {
  if (!c.a.attempts && !c.b.attempts && !c.onlyA.length && !c.onlyB.length)
    return [`No replay attempts of ${c.a.variant} or ${c.b.variant} on the same tickets.`]
  const sideLines = (s: VariantSide) => [
    `${s.variant}  (${s.settings ? settingsText(s.settings) : 'no attempts'}; replays ${s.replays.join(', ') || 'none'})`,
    ...(s.settingsDiffer ? ['  ! the attempts ran with different settings: the variant changed between replays'] : []),
    `  attempts: ${s.attempts}, green ${s.green}`,
    `  cost per attempt: ${spreadText(s.cost, usd)}`,
    `  passes per attempt: ${spreadText(s.passes)}`,
    `  fails per attempt: ${spreadText(s.fails)}; by cause: ${causesText(s.byCause)}`,
    `  held-out escapes per green attempt: ${spreadText(s.escapes)}; total ${s.escapesTotal}`,
  ]
  const cell = (m: Measures | null, few: boolean) =>
    m
      ? `${m.attempts}x${few ? '!' : ' '} ${usd(m.cost.median)} (${usd(m.cost.min)}–${usd(m.cost.max)}) green ${m.green} fails ${m.fails.median} esc ${m.escapesTotal}`
      : '-'
  const width = Math.max(6, ...c.tickets.map((t) => t.ticket.length))
  return [
    `Replay comparison over ${c.tickets.length} tickets both variants built`,
    '',
    ...sideLines(c.a),
    '',
    ...sideLines(c.b),
    ...(c.tickets.length
      ? [
          '',
          `per ticket: attempts, median cost (range), green attempts, median fails, escapes`,
          `  ${'ticket'.padEnd(width)}  ${c.a.variant}  |  ${c.b.variant}`,
          ...c.tickets.map((t) => `  ${t.ticket.padEnd(width)}  ${cell(t.a, t.aFew)}  |  ${cell(t.b, t.bFew)}`),
        ]
      : []),
    ...(c.tickets.some((t) => t.aFew || t.bFew) ? ['', `! marks a ticket with fewer than ${MIN_ATTEMPTS} attempts`] : []),
    ...(c.onlyA.length ? ['', `built only by ${c.a.variant}, left out: ${c.onlyA.join(', ')}`] : []),
    ...(c.onlyB.length ? ['', `built only by ${c.b.variant}, left out: ${c.onlyB.join(', ')}`] : []),
  ]
}
