/**
 * The run monitor's rules: what in a run's own record is a problem, and what to do about it.
 * See #build-run-monitor.
 *
 * Plain code, no model: the program finds the signal, keeps the lines and the limits, and says
 * what to do. It cannot say what is wrong, so a short agent session judges a slow check and
 * flaky tests before their ticket is filed (monitor-judge.ts). A red main line gets no session:
 * merges wait for its repair, and its ticket quotes the red output. Pure: it reads the board's
 * events, the tickets and the check records. run-monitor-run.ts does it.
 *
 * Each problem has a key. There is one open ticket for a key, at most TICKETS_PER_PROBLEM
 * tickets for a key in a run, and none after NO_EFFECT_STOP merged tickets in a row with no
 * effect. So a run repairs itself, and the repair ends.
 *
 * The problems: a slow check, a red main line, and flaky tests (#build-flaky-ticket, with its
 * pure parts in flaky-ticket.ts). All flaky tests of a run share one key, so one ticket collects
 * them.
 *
 * The overseer is a different part: it ends agent sessions that are stuck (#build-overseer).
 */
import type { BoardEvent, BoardEventMap, Ticket } from './board.ts'
import { FLAKY, FLAKY_LIST, freshTests, noEffectRun, testsOf } from './flaky-ticket.ts'
import type { Flake } from './flaky-ticket.ts'
import { analysis, criteriaOf, seen } from './monitor-judge.ts'
import type { Judged } from './monitor-judge.ts'
import { fenced } from './quoted.ts'
import { isStaticCheck } from './rubric.ts'
import { STUCK_HOLD } from './run-state.ts'

/** A test check that takes more than this share of its time limit gets a ticket. */
export const MONITOR_LINE = 0.4
/** The green full runs whose median is the time of a check. */
export const MONITOR_MEASURES = 5
export const TICKETS_PER_PROBLEM = 3
/** The merged tickets of one problem in a row that change nothing before the monitor stops. */
export const NO_EFFECT_STOP = 2
export const RED_MAIN = 'red-main'
export const slowKey = (cmd: string) => `slow-check:${cmd}`

/** What one check left on the record: a check of a pass, of a merge or of a full run. */
export type CheckRecord = { cmd: string; ticket: string; limit?: true; silent?: true; left?: number }

/** A check that is over the line: its last green times on the main line, and its slow tests. */
export type Slow = { key: string; cmd: string; medianMs: number; times: number[]; slow: string[] }

/** What the flaky-test ticket lists, the checks its tests were red in, and the ticket that saw
 *  its first test. */
export type Listing = { key: string; tests: string[]; cmds: string[]; of: string }

export type Tell = { act: 'tell'; key: string; text: string }
type SlowAction = ({ act: 'file' } & Slow) | ({ act: 'evidence'; ticket: string } & Slow) | Tell
export type Action = SlowAction | ({ act: 'file' } & Listing) | ({ act: 'evidence'; ticket: string } & Listing)

type Sample = { ms: number; at: number; slow: string[] }
type Problem = {
  filed: string[]
  /** The place, among the run's green merges, of the problem's last merged ticket. */
  mergedAt?: number
  /** No measurement after that merge was judged yet. */
  unjudged?: boolean
  noEffect: number
}
type History = {
  keyOf: Map<string, string>
  problems: Map<string, Problem>
  /** The green times of each check on the main line, oldest first. */
  samples: Map<string, Sample[]>
  records: CheckRecord[]
  told: Set<string>
  /** The flaky tests that a merge or a full run showed. */
  flakes: Flake[]
  /** The tests that each flaky-test ticket lists. */
  listed: Map<string, string[]>
  /** When each ticket of the run merged. */
  mergedAt: Map<string, string>
  /** The problems that an agent said no ticket can fix. */
  closed: Set<string>
}

const median = (ms: number[]) => [...ms].sort((a, b) => a - b)[Math.floor(ms.length / 2)]
const seconds = (ms: number) => Math.round(ms / 1000)

/** The samples that count for a problem: those after its last merged ticket. */
const after = (samples: Sample[], p: Problem | undefined) => samples.filter((s) => s.at >= (p?.mergedAt ?? 0))

/** The state of each problem of `run`, folded from the board's events. */
function historyOf(events: BoardEvent[], run: string, limitMs: number): History {
  const h: History = {
    keyOf: new Map(),
    problems: new Map(),
    samples: new Map(),
    records: [],
    told: new Set(),
    flakes: [],
    listed: new Map(),
    mergedAt: new Map(),
    closed: new Set(),
  }
  const mine = new Set<string>()
  const merges: string[] = []
  /** By merge commit: when it merged, and the checks that were red at it. */
  const atCommit = new Map<string, { id: string; at: string; red: NonNullable<BoardEventMap['ticket.merge']['red']> }>()
  const problem = (key: string) => h.problems.get(key) ?? h.problems.set(key, { filed: [], noEffect: 0 }).get(key)!
  const planned = (p: BoardEventMap['ticket.planned']) => {
    if (p.run !== run) return
    mine.add(p.id)
    // A repair of a red main line from before the monitor carries no key, and is one all the same.
    const key = p.monitor ?? (p.redMain ? RED_MAIN : undefined)
    if (!key) return
    const known = problem(key)
    if (!known.filed.includes(p.id)) known.filed.push(p.id)
    h.keyOf.set(p.id, key)
    if (p.flaky) h.listed.set(p.id, p.flaky)
  }
  const merged = (p: BoardEventMap['ticket.merge'], at: string) => {
    if (!p.green || !mine.has(p.id)) return
    merges.push(p.commit ?? '')
    h.mergedAt.set(p.id, at)
    const key = h.keyOf.get(p.id)
    // A ticket of the monitor files no problem from its own merge.
    if (p.commit) atCommit.set(p.commit, { id: p.id, at, red: key ? [] : (p.red ?? []) })
    if (key) Object.assign(problem(key), { mergedAt: merges.length - 1, unjudged: true })
  }
  /** The flaky tests of a full run: of its own reruns, and of the merge it ran on. A run of an
   *  older commit saw that commit's tree, so it counts as of that merge. */
  const flakesOf = (p: BoardEventMap['run.full-suite'], endedAt: string) => {
    const of = atCommit.get(p.commit)
    const at = of && merges.at(-1) !== p.commit ? of.at : endedAt
    for (const c of p.checks ?? []) if (c.flaky) h.flakes.push({ ticket: p.ticket, at, cmds: [c.cmd], tests: c.flaky })
    // Every check ran again on the merged commit and is green, so a red one there was flaky.
    if (of && !p.failed.length) for (const r of of.red) h.flakes.push({ ticket: of.id, at, cmds: [r.cmd], tests: r.tests })
  }
  const fullRun = (p: BoardEventMap['run.full-suite'], endedAt: string) => {
    if (p.run !== run || p.error) return
    flakesOf(p, endedAt)
    // The run measures the commit it took, also when a later merge came before its end.
    const found = merges.lastIndexOf(p.commit)
    const at = found < 0 ? Math.max(0, merges.length - 1) : found
    for (const c of p.checks ?? []) {
      h.records.push({ cmd: c.cmd, ticket: p.ticket, limit: c.limit, silent: c.silent, left: c.left })
      if (!c.ok || isStaticCheck(c.cmd)) continue
      h.samples.set(c.cmd, [...(h.samples.get(c.cmd) ?? []), { ms: c.ms, at, slow: c.slow ?? [] }])
    }
    const red = h.problems.get(RED_MAIN)
    if (red) {
      // A green line ends the count. A red one right after a repair merged counts it as no effect.
      if (!p.failed.length) Object.assign(red, { noEffect: 0, unjudged: false })
      else if (red.unjudged && at >= red.mergedAt!) Object.assign(red, { noEffect: red.noEffect + 1, unjudged: false })
    }
    for (const [cmd, samples] of h.samples) {
      const slow = h.problems.get(slowKey(cmd))
      if (!slow?.unjudged) continue
      const since = after(samples, slow)
      if (since.length < MONITOR_MEASURES) continue
      const over = median(since.slice(0, MONITOR_MEASURES).map((s) => s.ms)) > MONITOR_LINE * limitMs
      Object.assign(slow, { noEffect: over ? slow.noEffect + 1 : 0, unjudged: false })
    }
  }
  for (const e of events) {
    if (e.type === 'ticket.planned') planned(e.payload as BoardEventMap['ticket.planned'])
    else if (e.type === 'ticket.revised') {
      const p = e.payload as BoardEventMap['ticket.revised']
      if (p.flaky && h.keyOf.has(p.id)) h.listed.set(p.id, p.flaky)
    } else if (e.type === 'run.judged') {
      const p = e.payload as BoardEventMap['run.judged']
      if (p.run !== run) continue
      if (p.closed) h.closed.add(p.key)
      // A skipped test is listed by a ticket that never merges, so no later ticket takes it.
      if (p.skipped?.length) h.listed.set(`skipped:${e.seq}`, p.skipped)
    } else if (e.type === 'ticket.merge') merged(e.payload as BoardEventMap['ticket.merge'], e.at)
    else if (e.type === 'run.full-suite') fullRun(e.payload as BoardEventMap['run.full-suite'], e.at)
    else if (e.type === 'run.monitor') {
      const p = e.payload as BoardEventMap['run.monitor']
      if (p.run === run) h.told.add(p.key)
    }
  }
  return h
}

/** The problem's ticket that is parked, and its ticket that is still open. */
function ticketsOfProblem(p: Problem | undefined, tickets: Ticket[]): { parked?: Ticket; open?: Ticket } {
  const mine = tickets.filter((t) => !t.archived && p?.filed.includes(t.id))
  const parked = mine.find((t) => t.column === 'blocked' && t.heldBy === STUCK_HOLD)
  return { parked, open: mine.find((t) => t.column !== 'done' && t !== parked) }
}

/** Not started: its file can still take new evidence. */
const waits = (t: Ticket) => t.column === 'ready' || t.column === 'blocked'

const parkedTell = (key: string, t: Ticket): Tell => ({
  act: 'tell',
  key: `${key}:parked`,
  text: `${t.id}, the ticket for \`${key}\`, is parked. The run monitor files no other ticket for this problem. Look at it.`,
})

/** Why no new ticket is filed for a problem that is still there, when that is so. */
function closed(key: string, p: Problem | undefined): Tell | undefined {
  if (!p) return undefined
  const stop = (why: string, text: string): Tell => ({ act: 'tell', key: `${key}:${why}`, text })
  if (p.noEffect >= NO_EFFECT_STOP)
    return stop(
      'no-effect',
      `${p.noEffect} tickets for \`${key}\` merged in a row with no effect. The run monitor files no more. Look at it.`,
    )
  if (p.filed.length >= TICKETS_PER_PROBLEM)
    return stop('cap', `The run filed ${p.filed.length} tickets for \`${key}\`, its limit. The problem is still there. Look at it.`)
  return undefined
}

function slowActions(h: History, tickets: Ticket[], limitMs: number): SlowAction[] {
  return [...h.samples].flatMap(([cmd, samples]): SlowAction[] => {
    const key = slowKey(cmd)
    const p = h.problems.get(key)
    const { parked, open } = ticketsOfProblem(p, tickets)
    if (parked) return [parkedTell(key, parked)]
    if (h.closed.has(key)) return []
    const recent = after(samples, p).slice(-MONITOR_MEASURES)
    if (recent.length < MONITOR_MEASURES) return []
    const times = recent.map((s) => s.ms)
    const medianMs = median(times)
    if (medianMs <= MONITOR_LINE * limitMs) return []
    const found: Slow = { key, cmd, medianMs, times, slow: recent.at(-1)!.slow }
    if (open) return waits(open) ? [{ act: 'evidence', ticket: open.id, ...found }] : []
    return [closed(key, p) ?? { act: 'file', ...found }]
  })
}

/**
 * The flaky tests that no ticket has: file the one flaky-test ticket, or add them to the one
 * that waits to start. While it builds they wait for the next one. A pass of a ticket of the
 * monitor counts for nothing here, so no ticket comes from the monitor's own build.
 */
function flakyActions(h: History, tickets: Ticket[], passes: Flake[], onMain: (test: string) => boolean): Action[] {
  const flakes = [...h.flakes, ...passes.filter((f) => !h.keyOf.has(f.ticket))]
  const unnamed: Action[] = flakes
    .filter((f) => !f.tests.length)
    .flatMap((f) =>
      f.cmds.map((cmd) => ({
        act: 'tell' as const,
        key: `flaky-unnamed:${cmd}`,
        text: `\`${cmd}\` was red, then green on its rerun in ${f.ticket}, and its output names no test. Look at it.`,
      })),
    )
  const p = h.problems.get(FLAKY)
  const { parked, open } = ticketsOfProblem(p, tickets)
  if (parked) return [...unnamed, parkedTell(FLAKY, parked)]
  if (open && !waits(open)) return unnamed
  const tests = testsOf(flakes)
  const fresh = freshTests(tests, h.listed, h.mergedAt, onMain).map((t) => t.name)
  if (!fresh.length) return unnamed
  const has = (open && h.listed.get(open.id)) || []
  const names = [...new Set([...has, ...fresh])].slice(0, FLAKY_LIST)
  // A full ticket takes no more.
  if (open && names.every((n) => has.includes(n))) return unnamed
  const found = names.flatMap((n) => tests.get(n) ?? [])
  const listing: Listing = { key: FLAKY, tests: names, cmds: [...new Set(found.flatMap((t) => t.cmds))], of: found[0].tickets[0] }
  if (open) return [...unnamed, { act: 'evidence', ticket: open.id, ...listing }]
  if (p) p.noEffect = noEffectRun(tests, h.listed, h.mergedAt)
  return [...unnamed, closed(FLAKY, p) ?? { act: 'file', ...listing }]
}

/** A check killed at a limit while it is normally fast is a hang, which no ticket repairs. A
 *  killed check with a slow median is the slow-check problem. A process that a check left
 *  behind is stopped already; the person hears of both. */
function checkTells(records: CheckRecord[], h: History, limitMs: number): Tell[] {
  return records.flatMap((c): Tell[] => {
    const out: Tell[] = []
    const times = (h.samples.get(c.cmd) ?? []).slice(-MONITOR_MEASURES).map((s) => s.ms)
    if (c.limit && c.silent)
      out.push({
        act: 'tell',
        key: `hang:${c.cmd}`,
        text: `\`${c.cmd}\` hung in ${c.ticket}: it wrote nothing and used no processor, so werk killed it.`,
      })
    else if (c.limit && times.length && median(times) <= MONITOR_LINE * limitMs)
      out.push({
        act: 'tell',
        key: `hang:${c.cmd}`,
        text: `\`${c.cmd}\` hung in ${c.ticket}: werk killed it at its limit, and it takes ${seconds(median(times))} s on the main line.`,
      })
    if (c.left)
      out.push({
        act: 'tell',
        key: `left:${c.cmd}`,
        text: `\`${c.cmd}\` left ${c.left} process(es) behind in ${c.ticket}. werk stopped them.`,
      })
    return out
  })
}

/** What the monitor does now. `tickets`: the run's. `checks`: the checks of its passes and
 *  merges. `flakes`: the flaky checks of its passes. `onMain`: whether the main line holds a
 *  test of a ticket that did not merge. A thing the person was told once is not told again. */
export function watch(o: {
  events: BoardEvent[]
  tickets: Ticket[]
  checks: CheckRecord[]
  flakes?: Flake[]
  onMain?: (test: string) => boolean
  run: string
  limitMs: number
}): Action[] {
  const h = historyOf(o.events, o.run, o.limitMs)
  const red = ticketsOfProblem(h.problems.get(RED_MAIN), o.tickets).parked
  const actions: Action[] = [
    ...slowActions(h, o.tickets, o.limitMs),
    ...flakyActions(h, o.tickets, o.flakes ?? [], o.onMain ?? (() => false)),
    ...(red ? [parkedTell(RED_MAIN, red)] : []),
    ...checkTells([...o.checks, ...h.records], h, o.limitMs),
  ]
  const said = new Set(h.told)
  return actions.filter((a) => {
    if (a.act !== 'tell') return true
    if (said.has(a.key)) return false
    said.add(a.key)
    return true
  })
}

export type RedMain = { act: 'file'; cmds: string[] } | { act: 'evidence'; ticket: string; cmds: string[] } | Tell | { act: 'none' }

/**
 * What a red full run does. `events` hold the event of this run already, so the repair that
 * merged before it is judged. `covered`: the tickets whose merges this full run is the first to
 * test.
 *
 * A check killed at its limit whose check is slow belongs to the slow-check ticket, so it gets
 * no second ticket here. A monitor ticket of another problem never starts this one from its own
 * merge: the person hears of it, and no chain of repair tickets starts.
 */
export function redMain(o: {
  events: BoardEvent[]
  tickets: Ticket[]
  run: string
  limitMs: number
  commit: string
  failed: Array<{ cmd: string; limit?: true }>
  covered: string[]
}): RedMain {
  const h = historyOf(o.events, o.run, o.limitMs)
  const slow = new Set(slowActions(h, o.tickets, o.limitMs).flatMap((a) => (a.act === 'tell' ? [] : [a.cmd])))
  const takenBySlow = (cmd: string) => slow.has(cmd) || !!ticketsOfProblem(h.problems.get(slowKey(cmd)), o.tickets).open
  const cmds = o.failed.filter((c) => !(c.limit && takenBySlow(c.cmd))).map((c) => c.cmd)
  if (!cmds.length) return { act: 'none' }
  const p = h.problems.get(RED_MAIN)
  const { parked, open } = ticketsOfProblem(p, o.tickets)
  if (parked) return parkedTell(RED_MAIN, parked)
  if (open) return waits(open) ? { act: 'evidence', ticket: open.id, cmds } : { act: 'none' }
  const chain = o.covered.length > 0 && o.covered.every((id) => (h.keyOf.get(id) ?? RED_MAIN) !== RED_MAIN)
  if (chain)
    return {
      act: 'tell',
      key: `${RED_MAIN}:chain:${o.commit}`,
      text: `The main line is red (${cmds.join(', ')}) after ${o.covered.join(', ')} merged. A ticket of the run monitor gets no repair ticket of another problem. Look at it.`,
    }
  return closed(RED_MAIN, p) ?? { act: 'file', cmds }
}

/** #build-run-monitor: merges wait while a repair of a red main line can still go on, so no
 *  merge lands on a red line. `building`: the ticket has a build in flight. `mayStart`: the run
 *  still starts builds. A parked repair holds nothing. */
export function holdsMerges(tickets: Ticket[], building: (id: string) => boolean, mayStart: boolean): boolean {
  return tickets.some(
    (t) =>
      t.redMain &&
      !t.archived &&
      t.column !== 'done' &&
      (building(t.id) || t.column === 'merging' || (mayStart && (t.column === 'ready' || t.column === 'building'))),
  )
}

/** What the digest says about the monitor: the tickets it filed and what it told. Nothing when
 *  it did neither. */
export function monitorLines(events: BoardEvent[], run: string): string[] {
  const lines = events.flatMap((e) => {
    if (e.type !== 'ticket.planned' && e.type !== 'run.monitor') return []
    if ((e.payload as { run: string }).run !== run) return []
    if (e.type === 'run.monitor') return [`- ${(e.payload as BoardEventMap['run.monitor']).text}`]
    const p = e.payload as BoardEventMap['ticket.planned']
    return p.monitor ? [`- filed ${p.id} for \`${p.monitor}\`: ${p.title}`] : []
  })
  return lines.length ? ['## Run monitor', '', ...lines, ''] : []
}

/** The slow tests a ticket quotes, at most. */
const SLOW_LINES = 12

/** The ticket for a slow check. `checks`: the checks it must pass. `judged`: what the agent of
 *  the finding found. With no judgement the ticket gives the times and the usual repairs. */
export function slowTicket(o: Slow & { limitMs: number; checks: string[]; judged?: Judged }): { title: string; text: string } {
  const line = seconds(MONITOR_LINE * o.limitMs)
  const title = o.judged?.title ?? `Make \`${o.cmd}\` take less than ${line} s on the main line`
  const slow = o.slow.slice(0, SLOW_LINES).map((l) => l.slice(0, 160))
  const keep = 'Keep each behaviour that a test checks today. Remove or merge a test only when another test checks the same behaviour.'
  const what = o.judged
    ? `Get it under ${line} s.\n\n${analysis(o.judged)}\n\n${seen(o.judged, 'Where the time goes:')}\n\n${keep} Do not raise a time limit, and do not take tests out of the check.\n`
    : `Shorten the tests of this check until it takes less than ${line} s.\n\n${keep} First make the tests cheaper: run code in the test process and not in a new program, build a shared setup once, wait for a signal and not for a time, and let test files run at the same time. Do not raise a time limit, and do not take tests out of the check.\n${slow.length ? `\nSlow tests of the last full run:\n\n${fenced(slow.join('\n'))}\n` : ''}`
  const text = `title: ${title}
cites:
blocked_by:
stories:
touches: tests

## What to build

\`${o.cmd}\` takes a median of ${seconds(o.medianMs)} s on the main line, over its last ${o.times.length} green full runs (${o.times.map(seconds).join(', ')} s). The run kills it at ${seconds(o.limitMs)} s, and every new ticket adds tests. ${what}
## Acceptance criteria

- [ ] \`${o.cmd}\` runs on the main line in less than ${line} s
- [ ] Each behaviour that a test checked before is still checked${criteriaOf(o.judged)}

## Checks

${o.checks.map((c) => `- \`${c}\``).join('\n')}
`
  return { title, text }
}
