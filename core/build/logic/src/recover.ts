import type { Ticket } from '@werk/board'

/** One board event that a loop writes, as the core takes it: a type and its fields. */
export type RecoveryEvent = { type: string; [field: string]: unknown }

/**
 * The events that put a stopped loop's tickets back: every ticket of the subtree that is building or merging closes its open session and moves to ready
 * with the reason the loop stopped. Its next start builds those tickets first (#build-column-live).
 */
export function recoveryEvents(tickets: Ticket[], subtree: string, reason: string): RecoveryEvent[] {
  const events: RecoveryEvent[] = []
  for (const ticket of tickets) {
    if (!ticket.id.startsWith(`${subtree}/`) || (ticket.column !== 'building' && ticket.column !== 'merging')) continue
    if (ticket.session) events.push({ type: 'board:session-ended', id: ticket.id, session: ticket.session.id })
    events.push({ type: 'board:moved', id: ticket.id, to: 'ready', maker: 'builder-loop', reason })
  }
  return events
}
