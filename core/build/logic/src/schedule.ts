import type { Ticket } from '@werk/board'

/** Up to three tickets build at once, a first guess (#build-parallel). */
export const BUILD_CAP = 3

/** A ticket whose merge conflicts this many times in a row is parked as stuck (#build-conflict). */
export const CONFLICT_LIMIT = 10

const inSubtree = (subtree: string) => (ticket: Ticket) => ticket.id.startsWith(`${subtree}/`) && ticket.archived === undefined
const names = (ticket: Ticket) => ticket.touches.map((name) => name.trim().toLowerCase())

/** Whether two tickets change a module in common: the names alone decide, trimmed and in lower case (#build-parallel). */
export const sharesModule = (a: Ticket, b: Ticket): boolean => {
  const mine = new Set(names(a))
  return names(b).some((name) => mine.has(name))
}

/** The tickets of the subtree that wait only on a blocker, and whose blockers have all merged: they move to ready (#build-merge). */
export function unblocked(tickets: Ticket[], subtree: string): string[] {
  const done = new Set(tickets.filter((t) => t.column === 'done').map((t) => t.id))
  return tickets
    .filter(inSubtree(subtree))
    .filter((t) => t.column === 'blocked' && t.reason.startsWith('waits for') && t.blockedBy.every((id) => done.has(id)))
    .map((t) => t.id)
}

/** The ready tickets that can start now, in the order they start: a ticket that was built before comes first, then plan order. */
export function startable(tickets: Ticket[], subtree: string, cap: number = BUILD_CAP): string[] {
  const done = new Set(tickets.filter((t) => t.column === 'done').map((t) => t.id))
  const mine = tickets.filter(inSubtree(subtree))
  const running = mine.filter((t) => t.column === 'building')
  const ready = mine.filter((t) => t.column === 'ready' && t.blockedBy.every((id) => done.has(id)))
  const ordered = [...ready.filter((t) => t.builds > 0), ...ready.filter((t) => t.builds === 0)]
  const chosen: Ticket[] = []
  for (const ticket of ordered) {
    if (running.length + chosen.length >= cap) break
    if ([...running, ...chosen].some((other) => sharesModule(ticket, other))) continue
    chosen.push(ticket)
  }
  return chosen.map((t) => t.id)
}

export interface Plan {
  /** The one ticket that merges now: a ticket that came back green from a conflict goes before the others (#build-conflict). */
  merge?: string
  /** The tickets whose build starts now. */
  build: string[]
  /** The triggered tickets that the cap or a shared module refuses: they go back to ready. */
  refuse: string[]
  /** Nothing is left to merge, to start or to refuse. The run ends when no build is running either. */
  end: boolean
}

/**
 * What the merge loop does next (#build-merge). A merging ticket merges before any new build starts. A ticket in building that no build runs is either one the
 * merge queue sent back, which builds again first (#build-conflict), or one a person triggered, which starts only when the cap and the modules allow, like any
 * other ticket (#build-parallel). The run ends when every ticket is merged, parked, or waits on a parked one (#build-run-digest).
 */
export function plan(
  tickets: Ticket[],
  subtree: string,
  running: ReadonlySet<string>,
  returned: ReadonlySet<string>,
  front: ReadonlySet<string>,
  cap: number = BUILD_CAP,
): Plan {
  const mine = tickets.filter(inSubtree(subtree))
  const merging = mine.filter((t) => t.column === 'merging')
  const merge = (merging.find((t) => front.has(t.id)) ?? merging[0])?.id
  const building = mine.filter((t) => t.column === 'building')
  const idle = building.filter((t) => !running.has(t.id))
  const build = idle.filter((t) => returned.has(t.id)).map((t) => t.id)
  const holding = building.filter((t) => running.has(t.id) || returned.has(t.id))
  const accepted: Ticket[] = []
  const refuse: string[] = []
  for (const ticket of idle.filter((t) => !returned.has(t.id))) {
    const others = [...holding, ...accepted]
    if (others.length >= cap || others.some((other) => sharesModule(ticket, other))) refuse.push(ticket.id)
    else accepted.push(ticket)
  }
  build.push(...accepted.map((t) => t.id))
  if (refuse.length === 0) build.push(...startable(tickets, subtree, cap))
  const end = merge === undefined && build.length === 0 && refuse.length === 0 && building.length === 0
  return merge === undefined ? { build, refuse, end } : { merge, build: [], refuse, end: false }
}
