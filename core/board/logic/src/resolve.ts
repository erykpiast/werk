import { TICKET_ID } from './fold.ts'
import type { BoardState } from './state.ts'

export type Resolved = { ok: true; id: string } | { ok: false; error: string }

/**
 * A ticket named in a call. The full id `<subtree-id>/NN` names a ticket. With `byNumber`, the number after the slash also names
 * one when exactly one archived ticket ends in it; a number that fits two is refused (#agents-cli-tickets).
 */
export function resolveTicket(state: BoardState, ref: string, options: { byNumber?: boolean } = {}): Resolved {
  if (TICKET_ID.test(ref)) return state.tickets.has(ref) ? { ok: true, id: ref } : { ok: false, error: `no ticket ${ref} on the board` }
  if (options.byNumber && /^\d+$/.test(ref)) {
    const fits = [...state.tickets.values()].filter((t) => t.archived && Number(t.id.slice(t.id.indexOf('/') + 1)) === Number(ref)).map((t) => t.id)
    if (fits.length === 1) return { ok: true, id: fits[0] as string }
    if (fits.length > 1) return { ok: false, error: `${ref} fits more than one archived ticket (${fits.join(', ')}): give the full id` }
    return { ok: false, error: `no archived ticket ends in /${ref}` }
  }
  return { ok: false, error: `${ref} is not a ticket id: write <subtree-id>/NN` }
}
