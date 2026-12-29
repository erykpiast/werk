/**
 * The plan stage: one spec per subtree, then tickets from the spec. See #plan-stage, #plan-ticket,
 * #werk-loop-planner.
 *
 * Two inputs, different in kind. The scope is the subtree plus every decided card it rests
 * on, followed down and never up, in two tiers (#plan-scope). The scope is read in full
 * and verbatim — every card's title, why, body, rejected options, and sources — because it is
 * the brief. The rest of the map is a reference the planner consults by id and title, never
 * text it is handed.
 *
 * An open or proto card in the first tier — the subtree and the cards it links — stops the run
 * before any agent call: the planner would otherwise be free to fill the hole itself, and the
 * check on the far side could not tell a filled hole from a real answer. The second tier is
 * context: it never stops a run, and no ticket must cite it.
 *
 * The spec writer runs first and follows the to-spec template. The ticket step follows the
 * to-tickets rules: an outline, then the bodies in parallel batches, then a review — see
 * src/plan-ticket-step.ts (#plan-tickets-outline). The templates are prompt text, and every step
 * around them is code (#prin-logic). Both skills stop to ask a person. Here an agent answers
 * instead, and an answer that no card gives comes back as data, which this file proposes as a
 * card under the subtree with `werk add` — never only in the spec (#plan-stage). In the ticket
 * step only the outline writer gives such answers (#plan-tickets-answers).
 *
 * The subtree id is the key of everything a plan writes: the spec, the ticket directory and the
 * ticket ids. There is no run of its own. A second plan of the same subtree extends the first
 * (#plan-extend): both writers get what is already there, the open tickets are rewritten in
 * place, a ticket that started to build is never touched, and an open ticket the spec no longer
 * needs is archived (#plan-archive).
 *
 * Both writers read the code the target's main line holds now (#plan-reads-target), so a done
 * ticket counts as cover only where the code delivers it.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { appendBoard, foldBoard, readBoard } from './board.ts'
import type { BoardEventMap, PlanStep } from './board.ts'
import { readEvents } from './log.ts'
import { paths } from './project.ts'
import { mapIndex, planBlockers, planScope, renderCard } from './plan-tickets.ts'
import { planCopy, scopeEntries } from './plan-record.ts'
import { appendPipeline, NO_USAGE } from './pipeline.ts'
import { placeTickets, priorTickets, type Prior } from './ticket-place.ts'
import { builtCards } from './ticket-watch.ts'
import { mainLineTip } from './merge.ts'
import { runGit, runHeadless, type HeadlessResult } from './prototype.ts'
import { reap } from './reap.ts'
import { CODE, DECISIONS, HEADLESS } from './plan-prompts.ts'
import { writeTickets } from './plan-ticket-step.ts'
import { specProblem, specStories } from './spec-text.ts'
import type { TicketCheck } from './ticket.ts'
import type { Graph, GraphNode } from './types.ts'

export type { TicketCheck } from './ticket.ts'
export { renderCard, subtreeCards } from './plan-tickets.ts'
export { SPEC_SECTIONS, specProblem, specStories } from './spec-text.ts'

/** A decision an agent made that no card gave. Proposed as a card under the subtree. */
export type Proposal = { id: string; title: string; why?: string; body?: string }
export type ProposalResult = { id: string; ok: boolean; detail: string }

export type PlanResult =
  | { ok: false; reason: 'blocked'; blockedBy: string[] }
  | { ok: false; reason: 'agent-error'; step: 'spec' | 'tickets'; error: string }
  | { ok: false; reason: 'spec-invalid'; spec: string; error: string }
  | {
      ok: true
      run: string
      spec: string
      dir: string
      tickets: string[]
      /** Board ids of the tickets that passed their own checks and are on the board as planned
       *  now: new ones, and open ones this plan rewrote. */
      planned: string[]
      /** Open tickets of an earlier plan that this plan archived (#plan-archive). */
      archived: string[]
      checks: TicketCheck[]
      /** The review rewrites that gave way to the text they rewrote (#plan-tickets-keep-passing). */
      reverted?: string[]
      /** The conflicts the review's second read still found, and the order edges it reported
       *  that the program did not add (#plan-tickets-review, #plan-tickets-review-order). */
      open?: string[]
      proposed: ProposalResult[]
    }

const SPEC_TOOLS = ['Read', 'Grep', 'Glob', 'Write']
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000
/** #build-overseer-silence: the same limit the builder gets by default (`werk run --silence`). */
const DEFAULT_SILENCE_MS = 60 * 1000
const CLI_PATH = join(import.meta.dirname, 'cli.ts')

/** The to-spec template, inlined. #plan-stage: one spec per subtree. */
const SPEC_CONTRACT = (
  specPath: string,
  decisionsPath: string,
  subtreeId: string,
) => `You are the spec writer for a decision map. You are given one decided subtree, every card it links, and every further decided card those cards rest on, all in full, word for word, and an index of every other card id and title in the map, as a reference. The subtree and the cards it links are what this plan builds. The further cards are context: decisions the work must hold to, not work to plan on their own. A card marked built exists in the code already: the work uses it as it is, and does not plan it again.

${HEADLESS}

Process:

1. Read the code that exists now, at the path that the section "The code that exists now" gives, to learn the current state. With no such section, there is no code yet. Use the vocabulary of the cards.
2. Sketch the seams at which the feature will be tested. Prefer existing seams to new ones. Use the highest seam possible. The fewer seams, the better — the ideal number is one. The skill would ask a person whether these seams are right. You decide, from the cards.
3. Write the spec to ${specPath}, with the template below. Write nothing else, except the decisions file.

${DECISIONS(decisionsPath, subtreeId)}

<spec-template>

## Problem Statement

The problem that the user is facing, from the user's perspective.

## Solution

The solution to the problem, from the user's perspective.

## User Stories

A long, numbered list of user stories. Each one in the format:

1. As an <actor>, I want a <feature>, so that <benefit>

The list covers all aspects of the feature.

## Implementation Decisions

The decisions that were made: the modules that will be built or changed, their interfaces, architectural decisions, schema changes, API contracts, specific interactions. Cite the card id behind each decision. Do NOT include file paths or code snippets: they go out of date fast.

## Testing Decisions

What makes a good test here (external behaviour, not implementation details), which modules are tested, at which seam, and the prior art in the codebase.

## Out of Scope

What this spec does not cover.

## Further Notes

Anything else.

</spec-template>`

const nn = (num: number) => String(num).padStart(2, '0')

const EXTEND_SPEC = (specPath: string, spec: string) => `## The current spec of this subtree

An earlier plan wrote this spec to ${specPath}. Update it in place: keep what the cards still say, change what they no longer say, and add what is new. Keep the number of every user story that still holds, because existing tickets cite those numbers. A new story takes the next free number.

${spec}`

/** #plan-extend: what the outline writer is told about the tickets an earlier plan left. */
function extendTickets(prior: Prior, read: (num: number) => string, code: boolean, archivePath: string): string {
  const list = (nums: Iterable<number>) =>
    [...nums]
      .sort((a, b) => a - b)
      .map(nn)
      .join(', ') || '(none)'
  // #plan-reads-target: with the code in hand, a done ticket covers only what the code delivers.
  const cover = code
    ? 'They count as cover only for what the code delivers: write tickets for what they do not cover, and for what they cite or deliver that the code lacks.'
    : 'What they cite and deliver is already covered: write tickets only for what they do not cover.'
  const texts = [...prior.fixed.keys(), ...prior.open.keys()]
    .sort((a, b) => a - b)
    .map((num) => `### ${nn(num)}.md (${(prior.fixed.get(num) ?? prior.open.get(num))!.column})\n\n${read(num)}`)
  return `## Tickets that already exist for this subtree

An earlier plan wrote these tickets. Extend them in the outline. Do not plan a second set.

- Started to build (building, merging, done): ${list(prior.fixed.keys())}. Leave them out of the outline: they stay as they are, and a new ticket may wait on one. ${cover}
- Open (ready, blocked): ${list(prior.open.keys())}. Give each one an outline entry under its own number, so that it fits the spec. Its body is written again from your entry.
- Archived, or a follow-up of a failed held-out step: ${list(prior.reserved)}. Leave them out of the outline, and do not reuse these numbers.
- A new ticket takes the next free number, from ${nn(prior.next)} up.
- An open ticket that the spec no longer needs: leave it out of the outline, and list it in ${archivePath} as a JSON array of {"num": <number>, "reason": "<one sentence: why the spec no longer needs it>"}. The program archives it.

${texts.join('\n\n')}`
}

/** #plan-archive: the open tickets the outline writer dropped, each with its reason. A bare
 *  number is kept with no reason; anything else in the file is ignored. */
function readArchive(path: string): Map<number, string | undefined> {
  if (!existsSync(path)) return new Map()
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8'))
    if (!Array.isArray(raw)) return new Map()
    return new Map(
      raw.flatMap((r): Array<[number, string | undefined]> => {
        const num = Number(typeof r === 'object' && r ? r.num : r)
        const reason = typeof r?.reason === 'string' && r.reason.trim() ? r.reason.trim() : undefined
        return Number.isInteger(num) ? [[num, reason]] : []
      }),
    )
  } catch {
    return new Map()
  }
}

/** #plan-answers: a missing file means the writer did not finish its task. An
 *  empty list means no card is missing. Why the file is unusable, or undefined. */
function answersProblem(path: string): string | undefined {
  if (!existsSync(path)) return `the writer wrote no answers file at ${path}; it must write [] when no card is missing`
  const read = readProposals(path)
  return typeof read === 'string' ? read : undefined
}

function readProposals(path: string): Proposal[] | string {
  if (!existsSync(path)) return []
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8'))
    if (!Array.isArray(raw)) return `${path} is not a JSON array`
    return raw.filter((p): p is Proposal => typeof p?.id === 'string' && typeof p?.title === 'string')
  } catch (e) {
    return `${path} is not valid JSON: ${(e as Error).message}`
  }
}

/** Propose each decision with the werk CLI itself, against the project's log, so it gets the
 *  same checks and the same ghost status as a card a person's agent proposes (#map-ghost). */
function propose(cwd: string, logPath: string, subtreeId: string, path: string): ProposalResult[] {
  const read = readProposals(path)
  if (typeof read === 'string') return [{ id: '(decisions)', ok: false, detail: read }]
  return read.map((p) => {
    const args = [CLI_PATH, 'add', p.id, '--parent', subtreeId, '--who', 'me', '--title', p.title]
    if (p.why) args.push('--why', p.why)
    if (p.body) args.push('--body', p.body)
    const r = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', env: { ...process.env, WERK_LOG: logPath } })
    return { id: p.id, ok: r.status === 0, detail: (r.status === 0 ? r.stdout : r.stderr).trim().split('\n')[0] }
  })
}

type PlanOpts = {
  timeoutMs?: number
  silenceMs?: number
  logPath?: string
  boardPath?: string
  /** The project's target repository, whose main line the writers read (#plan-reads-target). */
  target?: string
}

/**
 * #plan-reads-target: the target's main line, checked out on its own for the writers to read.
 * The main line, not the target's working tree: a merge can move the branch without a checkout.
 * No target, no main line, or a main line with no files: the plan reads the cards alone.
 */
async function checkoutTarget(repo: string | undefined): Promise<{ path: string; remove: () => Promise<void> } | undefined> {
  if (!repo) return undefined
  const tip = await mainLineTip(repo).catch(() => undefined)
  if (!tip) return undefined
  const files = await runGit(repo, ['ls-tree', '-r', '--name-only', tip])
  if (files.code !== 0 || !files.stdout.trim()) return undefined
  const parent = mkdtempSync(join(tmpdir(), 'werk-plan-'))
  const path = join(parent, 'code')
  const add = await runGit(repo, ['worktree', 'add', '--detach', path, tip])
  if (add.code !== 0) {
    rmSync(parent, { recursive: true, force: true })
    return undefined
  }
  return {
    path,
    remove: async () => {
      // #build-folder-reap
      reap([parent])
      await runGit(repo, ['worktree', 'remove', '--force', path])
      rmSync(parent, { recursive: true, force: true })
      await runGit(repo, ['worktree', 'prune'])
    },
  }
}

/**
 * The plan's own record in the pipeline log: the seq of its start event, and, once the writers
 * are about to run, what they were given (#ms-store-scope, #ms-store-plancopy).
 */
type PlanRecord = {
  seq?: number
  started: number
  copy?: {
    specPath: string
    dir: string
    answers: { spec: string; tickets: string }
    before: { spec: string; open: Map<number, string>; known: Set<number> }
  }
}

/** Plan a subtree, with its start, its steps and its end on the board (#ui-board-plan). */
export async function plan(cwd: string, g: Graph, subtreeId: string, opts: PlanOpts = {}): Promise<PlanResult> {
  const boardPath = opts.boardPath ?? paths.board
  const run = subtreeId
  appendBoard('plan.started', { run, pid: process.pid }, { path: boardPath })
  const step = (s: PlanStep, log?: string) =>
    appendBoard('plan.step', log ? { run, step: s, log: relative(cwd, log) } : { run, step: s }, { path: boardPath })
  const rec: PlanRecord = { started: Date.now() }
  let result: PlanResult
  const code = await checkoutTarget(opts.target)
  try {
    result = await planSubtree(cwd, g, subtreeId, opts, step, rec, code?.path)
  } catch (e) {
    appendBoard('plan.ended', { run, result: 'error', detail: (e as Error).message }, { path: boardPath })
    endRecord(cwd, subtreeId, rec, 'error', [])
    throw e
  } finally {
    await code?.remove()
  }
  const end = planEnd(run, result)
  appendBoard('plan.ended', end, { path: boardPath })
  endRecord(cwd, subtreeId, rec, end.result, result.ok ? result.archived : [])
  return result
}

/** The start of one writer session, with its transcript: the run view shows it as running
 *  and reads its log. */
function sessionStarted(cwd: string, subtreeId: string, rec: PlanRecord, name: string, log: string): void {
  appendPipeline('step.started', {
    build: `${subtreeId}@${rec.seq}`,
    ticket: subtreeId,
    step: 'session',
    name,
    file: relative(cwd, log),
  })
}

/**
 * One writer session of the plan, in the shape of a build's session event (#ms-cost: spec and
 * ticket cost per spec). The plan's own key stands in for the build, and the subtree for the
 * ticket, so the stage fold reads it like any other session.
 */
function sessionEnded(cwd: string, subtreeId: string, rec: PlanRecord, name: string, log: string, r: HeadlessResult, since: number): void {
  appendPipeline('step.ended', {
    build: `${subtreeId}@${rec.seq}`,
    ticket: subtreeId,
    step: 'session',
    name,
    ms: Date.now() - since,
    result: r.error ? 'error' : 'ok',
    costUsd: r.costUsd ?? NO_USAGE.costUsd,
    tokens: r.tokens ?? NO_USAGE.tokens,
    ...(r.subagents !== undefined ? { responses: r.responses, subagents: r.subagents } : {}),
    ...(r.turns !== undefined ? { turns: r.turns } : {}),
    file: relative(cwd, log),
    ...(r.error ? { error: r.error } : {}),
  })
}

/**
 * End the plan's record: copy what the plan changed into a directory named by its start event,
 * and append its end event, which names that directory (#ms-store-plancopy). A ticket the plan
 * kept as it was is listed in the copy, not copied.
 */
function endRecord(cwd: string, subtreeId: string, rec: PlanRecord, result: string, archived: string[]): void {
  if (rec.seq === undefined) return
  let file: string | undefined
  if (rec.copy) {
    const { specPath, dir, before, answers } = rec.copy
    const read = (p: string) => (existsSync(p) ? readFileSync(p, 'utf8') : '')
    const tickets = new Map(
      (existsSync(dir) ? readdirSync(dir) : []).filter((f) => /^\d+\.md$/.test(f)).map((f) => [Number(f.slice(0, -3)), read(join(dir, f))]),
    )
    const spec = read(specPath)
    const copy = planCopy(before, { spec, tickets }, new Set(archived.map((id) => Number(id.slice(subtreeId.length + 1)))))
    const out = join(cwd, '.werk', 'plans', subtreeId, String(rec.seq))
    mkdirSync(out, { recursive: true })
    if (copy.spec === 'new' || copy.spec === 'changed') writeFileSync(join(out, 'spec.md'), spec)
    for (const [key, state] of Object.entries(copy.tickets)) {
      if (state === 'new' || state === 'changed') writeFileSync(join(out, `${key}.md`), tickets.get(Number(key))!)
    }
    // #werk-plancopy-answers: the answer records each writer returned, one file per writer.
    if (existsSync(answers.spec)) writeFileSync(join(out, 'spec-answers.json'), read(answers.spec))
    if (existsSync(answers.tickets)) writeFileSync(join(out, 'ticket-answers.json'), read(answers.tickets))
    writeFileSync(join(out, 'copy.json'), JSON.stringify(copy, null, 2) + '\n')
    file = relative(cwd, out)
  }
  appendPipeline('step.ended', {
    stage: 'plan',
    step: 'plan',
    subtree: subtreeId,
    plan: rec.seq,
    ms: Date.now() - rec.started,
    result,
    ...(file ? { file } : {}),
  })
}

function planEnd(run: string, r: PlanResult): BoardEventMap['plan.ended'] {
  if (r.ok) {
    const detail = [...(r.reverted ?? []), ...(r.open ?? [])].join(' ')
    return { run, result: 'ok', planned: r.planned, archived: r.archived, ...(detail ? { detail } : {}) }
  }
  if (r.reason === 'blocked') return { run, result: 'blocked', detail: `open or proto cards in the scope: ${r.blockedBy.join(', ')}` }
  if (r.reason === 'agent-error') return { run, result: 'agent-error', step: r.step, detail: r.error }
  return { run, result: 'spec-invalid', detail: r.error }
}

async function planSubtree(
  cwd: string,
  g: Graph,
  subtreeId: string,
  opts: PlanOpts,
  step: (s: PlanStep, log?: string) => void,
  rec: PlanRecord,
  code: string | undefined,
): Promise<PlanResult> {
  // #plan-scope-built: a built card is in the scope in full, marked, and the walk stops at it.
  const built = builtCards(g, foldBoard(readBoard(opts.boardPath ?? paths.board)))
  const { tree, linked, cards, context, cite } = planScope(g, subtreeId, built)
  const logPath = opts.logPath ?? paths.log
  const show = (n: GraphNode) => renderCard(g, n, { built: built.has(n.id) })
  const subtree = [
    `## Subtree (${subtreeId})`,
    ...tree.map(show),
    ...(linked.length ? [`## Cards the subtree links`, ...linked.map(show)] : []),
    ...(context.length ? [`## Further cards the work rests on (context)`, ...context.map(show)] : []),
  ].join('\n\n')
  // #ms-store-scope: what this plan reads, with the log position that gives each card's text.
  rec.seq = appendPipeline('step.started', {
    stage: 'plan',
    step: 'plan',
    subtree: subtreeId,
    scope: scopeEntries(g, readEvents(logPath), cards, context),
    size: { tier1: cards.length, tier2: context.length, chars: subtree.length },
  }).seq
  const blockedBy = planBlockers(g, subtreeId, built)
  if (blockedBy.length > 0) return { ok: false, reason: 'blocked', blockedBy }

  // The subtree is the key: a second plan of it finds the first one's spec and tickets.
  const run = subtreeId
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const silenceMs = opts.silenceMs ?? DEFAULT_SILENCE_MS
  const boardPath = opts.boardPath ?? paths.board
  const specDir = join(cwd, '.werk', 'specs')
  const dir = join(cwd, '.werk', 'tickets', run)
  mkdirSync(specDir, { recursive: true })
  mkdirSync(dir, { recursive: true })

  // #plan-extend: what an earlier plan of this subtree left. The files of tickets the plan
  // may not change are kept aside, and put back if a writer touched them.
  const prior = priorTickets(boardPath, run)
  const ticketPath = (num: number) => join(dir, `${nn(num)}.md`)
  const readTicketText = (num: number) => (existsSync(ticketPath(num)) ? readFileSync(ticketPath(num), 'utf8') : '')
  const kept = new Map([...prior.fixed.keys(), ...prior.reserved].map((num) => [num, readTicketText(num)]))

  const ids = cite.map((n) => n.id)
  const index = `## Map index (reference only)\n\n${mapIndex(g)}`

  // 1. Spec (#plan-stage).
  const specPath = join(specDir, `${run}.md`)
  const specDecisions = join(specDir, `${run}.decisions.json`)
  const ticketDecisions = join(specDir, `${run}.ticket-decisions.json`)
  const outlinePath = join(dir, 'outline.json')
  const archivePath = join(dir, 'archive.json')
  // An earlier plan's output files would be read again as this plan's answers.
  for (const p of [specDecisions, ticketDecisions, outlinePath, archivePath]) rmSync(p, { force: true })
  const priorSpec = existsSync(specPath) ? readFileSync(specPath, 'utf8') : ''
  // #ms-store-plancopy: what the writers are given, to tell what they changed.
  rec.copy = {
    specPath,
    dir,
    answers: { spec: specDecisions, tickets: ticketDecisions },
    before: {
      spec: priorSpec,
      open: new Map([...prior.open.keys()].map((num) => [num, readTicketText(num)])),
      known: new Set([...prior.open.keys(), ...prior.fixed.keys(), ...prior.reserved]),
    },
  }
  const extendSpec = priorSpec ? `\n\n${EXTEND_SPEC(specPath, priorSpec)}` : ''
  // #plan-reads-target: both writers may read the checked-out main line, outside their cwd.
  const codeText = code ? `\n\n${CODE(code)}` : ''
  const readCode = code ? { extraArgs: ['--add-dir', code] } : {}
  // #ms-store-detail: each writer's transcript is a file of this plan, so a later plan of the
  // subtree does not overwrite the file its event names.
  const sessionDir = join(cwd, '.werk', 'plans', subtreeId, String(rec.seq))
  mkdirSync(sessionDir, { recursive: true })
  const specLog = join(sessionDir, 'spec-writer.jsonl')
  step('spec', specLog)
  const since = Date.now()
  sessionStarted(cwd, subtreeId, rec, 'spec-writer', specLog)
  const spec = await runHeadless(
    cwd,
    `${SPEC_CONTRACT(specPath, specDecisions, subtreeId)}${extendSpec}${codeText}\n\n${subtree}\n\n${index}`,
    {
      timeoutMs,
      silenceMs,
      tools: SPEC_TOOLS,
      role: 'spec-writer',
      logPath: specLog,
      instructions: true,
      ...readCode,
    },
  )
  sessionEnded(cwd, subtreeId, rec, 'spec-writer', specLog, spec, since)
  if (spec.error) return { ok: false, reason: 'agent-error', step: 'spec', error: spec.error }
  const specAnswers = answersProblem(specDecisions)
  if (specAnswers) return { ok: false, reason: 'agent-error', step: 'spec', error: specAnswers }
  const proposed = propose(cwd, logPath, subtreeId, specDecisions)
  const specText = existsSync(specPath) ? readFileSync(specPath, 'utf8') : ''
  const problem = specText ? specProblem(specText) : `no spec at ${specPath}`
  if (problem) return { ok: false, reason: 'spec-invalid', spec: specPath, error: problem }
  const stories = specStories(specText)

  // 2. Tickets from the spec (#plan-ticket): an outline, then the bodies, then a review
  // (#plan-tickets-outline). Only the outline writer writes an answers file, beside the spec
  // (#plan-tickets-answers).
  const hasPrior = prior.open.size + prior.fixed.size + prior.reserved.size > 0
  const extend = hasPrior ? `\n\n${extendTickets(prior, readTicketText, !!code, archivePath)}` : ''
  step('tickets', join(sessionDir, 'outline-writer.jsonl'))
  const tickets = await writeTickets({
    dir,
    outlinePath,
    decisionsPath: ticketDecisions,
    subtreeId,
    ids,
    stories,
    spec: specText,
    outlineBrief: `${extend.trim()}${codeText}\n\n## Spec\n\n${specText}\n\n${subtree}\n\n${index}`.trim(),
    codeText: codeText.trim(),
    open: new Set(prior.open.keys()),
    fixed: new Set([...prior.fixed.keys(), ...prior.reserved]),
    card: (id) => {
      const n = g.nodes.get(id)
      return n ? show(n) : undefined
    },
    session: async (name, prompt, o) => {
      const log = join(sessionDir, `${name}.jsonl`)
      const since = Date.now()
      sessionStarted(cwd, subtreeId, rec, name, log)
      const r = await runHeadless(cwd, prompt, { timeoutMs, silenceMs, logPath: log, ...readCode, ...o })
      sessionEnded(cwd, subtreeId, rec, name, log, r, since)
      return r
    },
  })
  if (!tickets.ok) return { ok: false, reason: 'agent-error', step: 'tickets', error: tickets.error }
  const ticketAnswers = answersProblem(ticketDecisions)
  if (ticketAnswers) return { ok: false, reason: 'agent-error', step: 'tickets', error: ticketAnswers }
  step('checks')
  proposed.push(...propose(cwd, logPath, subtreeId, ticketDecisions))

  // A ticket that started to build, an archived one and a follow-up are not the plan's to
  // change (#plan-extend): whatever a writer did to their files is undone.
  for (const [num, text] of kept) if (text && readTicketText(num) !== text) writeFileSync(ticketPath(num), text)

  // #plan-archive: an open ticket the outline writer listed as dropped, and left out of the
  // outline, goes off the board with its reason. A restore puts it back.
  const outlined = new Set(tickets.entries.map((e) => e.num))
  const dropped = readArchive(archivePath)
  const retire = new Set([...dropped.keys()].filter((num) => prior.open.has(num) && !outlined.has(num)))
  rmSync(archivePath, { force: true })
  const archived: string[] = []
  for (const num of [...retire].sort((a, b) => a - b)) {
    const id = prior.open.get(num)!.id
    const reason = dropped.get(num) ?? `the current spec of #${subtreeId} no longer needs it`
    appendBoard('ticket.archived', { id, reason }, { path: boardPath })
    archived.push(id)
  }

  // 3. The checks, then the board: the place operation (#build-place-tickets).
  const placed = placeTickets(g, subtreeId, {
    cwd,
    boardPath,
    logPath,
    ticketsDir: join(cwd, '.werk', 'tickets'),
    retired: retire,
    spec: specText,
  })

  return {
    ok: true,
    run,
    spec: specPath,
    dir,
    tickets: placed.tickets,
    planned: placed.planned,
    archived,
    checks: placed.checks,
    proposed,
    ...(tickets.reverted.length ? { reverted: tickets.reverted } : {}),
    ...(tickets.open.length ? { open: tickets.open } : {}),
  }
}
