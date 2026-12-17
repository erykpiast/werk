import type { Ticket } from '@werk/board'

/** At most one ticket builds at a time in this loop. A second ticket builds beside it only when a later change raises this cap (#build-parallel). */
export const BUILD_CAP = 1

export type Action = { kind: 'merge'; id: string } | { kind: 'build'; id: string } | { kind: 'end' }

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

/**
 * What the merge loop does next. A merging ticket merges before any new build, and a ticket that came back to building from the merge queue builds again
 * before any other ticket starts (#build-conflict). The run ends when nothing is merging, building or startable:
 * every ticket is merged, parked, or waits on a parked one (#build-run-digest).
 */
export function nextAction(tickets: Ticket[], subtree: string): Action {
  const mine = tickets.filter(inSubtree(subtree))
  const merging = mine.find((t) => t.column === 'merging')
  if (merging) return { kind: 'merge', id: merging.id }
  const returned = mine.find((t) => t.column === 'building')
  if (returned) return { kind: 'build', id: returned.id }
  const next = startable(tickets, subtree)[0]
  return next === undefined ? { kind: 'end' } : { kind: 'build', id: next }
}
