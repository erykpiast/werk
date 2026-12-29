/**
 * The pure half of the merge loop: what it reads back off the board. Split from run.ts so the
 * 90% line gate can hold it without holding git and the agents — see
 * #how-test-coverage.
 */
import type { BoardEvent, BoardEventMap, Ticket } from './board.ts'
import type { Failure } from './build-prompt.ts'
import type { Step } from './heldout-text.ts'
import { touchesOverlap } from './ticket.ts'

/** The failure a red merge left for the ticket's next build, read back off the board. */
export function mergeFailure(t: Ticket): Failure | undefined {
  const m = t.lastMerge
  if (!m || m.green) return undefined
  return {
    kind: 'merge',
    cmd: m.cmd ?? '?',
    code: m.code ?? -1,
    tail: m.detail ?? '',
    ...(m.checks ? { checks: m.checks } : {}),
    ...(m.conflict ? { conflict: true } : {}),
  }
}

/** The merges after which git could not merge a ticket in a row that stop the merge loop as
 *  stuck, so a conflict that never resolves cannot run without end (#build-conflict). */
export const CONFLICT_LIMIT = 10

/** What the ticket's next build starts from, and the failure its first pass reads.
 *
 *  - A build whose process died goes on from its own branch, which holds every pass it
 *    committed, and the death is its failure (#build-died).
 *  - A green build that never merged — the merge loop stopped while the ticket was in
 *    merging (#build-column-live) — goes on from its own branch, with no failure.
 *  - After a red merge, a conflict or a red check, the build starts on the branch the merge
 *    took, with the main line's tip merged into it, and the merge's output as its failure
 *    (#build-conflict). The work is kept.
 *
 *  A `startFrom` branch is only a candidate: the build uses it only when it sits on the main
 *  line's tip, and starts fresh otherwise. */
export function resumeOf(t: Ticket): { startFrom?: string; resolveFrom?: string; lastFailure?: Failure } {
  const own = t.loopRun ? `werk-build/${t.loopRun}` : undefined
  // #build-died: a build whose process died goes on from the passes it committed.
  if (t.lastEnd === 'died' && own) return { startFrom: own, lastFailure: { kind: 'died', detail: 'the build process died mid-pass' } }
  if (t.lastEnd === 'green' && own && t.lastMerge?.branch !== own) return { startFrom: own }
  const lastFailure = mergeFailure(t)
  if (!lastFailure) return {}
  const branch = t.lastMerge!.branch
  return branch ? { resolveFrom: branch, lastFailure } : { lastFailure }
}

/** #build-conflict: the ticket the merge queue takes next. A repair of a red main line comes
 *  first, and `held` lets no other merge go (#build-run-monitor). Then a ticket whose last merge
 *  was red comes first when it is back, so no other merge moves the main line under it again;
 *  the rest go in the board's order. */
export function nextToMerge(merging: Ticket[], held = false): Ticket | undefined {
  const repair = merging.find((t) => t.redMain)
  if (repair || held) return repair
  return merging.find((t) => t.lastMerge?.green === false) ?? merging[0]
}

/** #build-stuck-park: the hold on a ticket that hit its retry cap or its conflict limit. It
 *  keeps the ticket in blocked, and with it every ticket that needs it, until a person moves it
 *  to ready. */
export const STUCK_HOLD = 'stuck'

/** The tickets that need `id`, directly or through others. */
export function dependentsOf(tickets: Ticket[], id: string): string[] {
  const out = new Set<string>()
  const visit = (of: string) => {
    for (const t of tickets) {
      if (!t.blockedBy.includes(of) || out.has(t.id)) continue
      out.add(t.id)
      visit(t.id)
    }
  }
  visit(id)
  return [...out]
}

/** #st-build-run-cap: the passes a ticket's next build may use. A pass after a conflict does
 *  not count against the cap (#build-conflict): every conflict gives one pass back. Nor does
 *  a pass that ended on a spec gap (#build-retry-cap). */
export function passesLeft(t: Ticket, cap: number): number {
  return cap - (t.passes - t.conflicts - t.freePasses - t.spentBefore)
}

/**
 * The next ticket to start beside the builds in flight, if one may (#build-parallel).
 *
 * The order: the run monitor's tickets, a repair of a red main line first (#build-run-monitor);
 * then a ticket already in building — a red merge, or a build that died — then the ready
 * tickets a person triggered (#ui-board-control), then those a stopped merge loop returned to
 * ready (#build-column-live), then the rest of ready, each group in the board's order. A
 * ticket starts only when its modules share none with a build in flight or a ticket in merging;
 * one that overlaps waits, and a later one may start in its place. A ticket of the monitor
 * takes the next free slot whatever it touches, and holds no other ticket back: a conflict
 * costs time, and a repair that waits costs the run.
 *
 * The soft order (`after`, #plan-tickets-review-order) delays a ready ticket and never blocks
 * it. It does not start while a ticket in its `after` is building or merging, and among the
 * others it comes behind the ready tickets whose `after` tickets are all merged. A parked,
 * held, archived or missing ticket delays nothing. A ticket that already started, a ticket of
 * the monitor and a person's trigger do not wait. Every holder is one that started and so is
 * not delayed itself, so the soft order cannot lock two tickets.
 */
export function nextToBuild(tickets: Ticket[], inFlight: (id: string) => boolean, touchesOf: (t: Ticket) => string[]): Ticket | undefined {
  const inColumn = (c: Ticket['column']) =>
    tickets.filter((t) => t.column === c && !t.archived).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  const ready = inColumn('ready')
  const building = inColumn('building')
  const urgent = (t: Ticket) => !!(t.redMain || t.monitor)
  const busy = tickets.filter((t) => !urgent(t) && (inFlight(t.id) || t.column === 'merging')).map(touchesOf)
  const byId = new Map(tickets.map((t) => [t.id, t]))
  /** The tickets of `after` that may still merge and have not. */
  const unmerged = (t: Ticket) =>
    (t.after ?? []).flatMap((id) => {
      const a = byId.get(id)
      return a && !a.archived && !a.heldBy && a.column !== 'done' ? [a] : []
    })
  const delayed = (t: Ticket) =>
    t.column === 'ready' &&
    !t.triggered &&
    !urgent(t) &&
    unmerged(t).some((a) => inFlight(a.id) || a.column === 'building' || a.column === 'merging')
  const rest = ready.filter((t) => !t.triggered).sort((a, b) => Number(unmerged(a).length > 0) - Number(unmerged(b).length > 0))
  const order = [
    ...[...building, ...ready].filter(urgent).sort((a, b) => Number(!!b.redMain) - Number(!!a.redMain)),
    ...building,
    ...ready.filter((t) => t.triggered),
    ...rest.filter((t) => t.loopStop),
    ...rest.filter((t) => !t.loopStop),
  ]
  return order
    .filter((t) => !inFlight(t.id) && !delayed(t))
    .find((t) => {
      const own = urgent(t) ? [] : touchesOf(t)
      return urgent(t) || busy.every((other) => !touchesOverlap(own, other))
    })
}

/** The green merges of the run's tickets that no full run has tested yet, oldest first
 *  (#build-full-suite-main). `failed`: the checks that were red on any of them
 *  (#build-merge-red), which the next full run runs again. */
export function sinceFullRun(events: BoardEvent[], tickets: Ticket[]): { covered: string[]; failed: string[] } {
  const merges = ofTickets(events, tickets)
    .filter(isGreenMerge)
    .map((e) => e.payload as BoardEventMap['ticket.merge'])
  const tested = new Set(
    events.filter((e) => e.type === 'run.full-suite').map((e) => (e.payload as BoardEventMap['run.full-suite']).commit),
  )
  const fresh = merges.slice(merges.findLastIndex((m) => m.commit !== undefined && tested.has(m.commit)) + 1)
  return { covered: fresh.map((m) => m.id), failed: [...new Set(fresh.flatMap((m) => m.failedChecks ?? []))] }
}

/** The held-out steps a run after a merge holds: those of the run's tickets that are merged
 *  onto the main line and not archived (#st-heldout-merged-only). A step of a ticket still
 *  building describes code nobody merged, and one of an archived ticket describes code no
 *  ticket will build. */
export function mergedSteps(steps: Step[], tickets: Ticket[]): Step[] {
  const merged = new Set(tickets.filter((t) => t.column === 'done' && !t.archived).map((t) => t.id))
  return steps.filter((s) => merged.has(s.ticket))
}

/** The held-out result on the main line's tip: the last one recorded after the run's last
 *  green merge, for that merge's ticket. Held-out runs go on beside the merge queue and can end
 *  out of order, so a later result can belong to an older commit (#st-heldout-beside). Unset
 *  when the last merge has no result yet. */
export function lastHeldout(events: BoardEvent[], tickets: Ticket[]) {
  const mine = ofTickets(events, tickets)
  const at = mine.findLastIndex(isGreenMerge)
  const after = at < 0 ? mine : mine.slice(at + 1)
  const id = at < 0 ? undefined : (mine[at].payload as { id: string }).id
  const hit = after.filter((e) => e.type === 'ticket.heldout' && (id === undefined || (e.payload as { id: string }).id === id)).at(-1)
  return hit?.payload as BoardEventMap['ticket.heldout'] | undefined
}

/** The id of the run's ticket whose green merge moved the main line last. */
export function lastMerged(events: BoardEvent[], tickets: Ticket[]): string | undefined {
  const hit = ofTickets(events, tickets).findLast(isGreenMerge)
  return hit ? (hit.payload as { id: string }).id : undefined
}

const isGreenMerge = (e: BoardEvent) => e.type === 'ticket.merge' && (e.payload as BoardEventMap['ticket.merge']).green

/** #build-full-suite-main: the run's last green merge, when the full suite has not run on its
 *  commit. One run covers every merge before it, so merges made during a full run wait for one. */
export function uncheckedMerge(events: BoardEvent[], tickets: Ticket[]): { ticket: string; commit: string } | undefined {
  const hit = ofTickets(events, tickets).findLast(isGreenMerge)
  const p = hit?.payload as BoardEventMap['ticket.merge'] | undefined
  if (!p?.commit) return undefined
  const done = events.some((e) => e.type === 'run.full-suite' && (e.payload as BoardEventMap['run.full-suite']).commit === p.commit)
  return done ? undefined : { ticket: p.id, commit: p.commit }
}

/** #build-check-time-hard: how long each test check took in the latest full run on the main line
 *  that says so: green, or killed at its limit. A red run that ended early says nothing about
 *  the length of the suite. */
export function lastCheckTimes(events: BoardEvent[]): Array<{ cmd: string; ms: number; limit?: true }> {
  const latest = new Map<string, { cmd: string; ms: number; limit?: true }>()
  for (const e of events) {
    if (e.type !== 'run.full-suite') continue
    for (const c of (e.payload as BoardEventMap['run.full-suite']).checks ?? [])
      if (c.ok || c.limit) latest.set(c.cmd, { cmd: c.cmd, ms: c.ms, ...(c.limit ? { limit: true as const } : {}) })
  }
  return [...latest.values()]
}

function ofTickets(events: BoardEvent[], tickets: Ticket[]): BoardEvent[] {
  const ids = new Set(tickets.map((t) => t.id))
  return events.filter((e) => ids.has((e.payload as { id?: string }).id ?? ''))
}

/** The open follow-up of one kind for a merged ticket: a step follow-up carries held-out steps,
 *  a rework follow-up reworks a changed decision (#st-followup-one-open). `started` says it left
 *  ready and blocked, so its file can no longer take more. */
export function openFollowUp(
  tickets: Ticket[],
  source: string,
  kind: 'steps' | 'rework',
): { ticket: Ticket; started: boolean } | undefined {
  const open = tickets.find(
    (t) => !t.archived && t.column !== 'done' && t.followUpOf === source && (kind === 'rework' ? t.rework : !t.rework && !!t.steps?.length),
  )
  return open && { ticket: open, started: open.column !== 'ready' && open.column !== 'blocked' }
}
