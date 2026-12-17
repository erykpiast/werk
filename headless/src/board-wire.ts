import type { BoardView, TicketDetail } from '@werk/wire'
import { call } from './chat-wire.ts'

/** The board as the server folds it now. */
export const readBoard = (): Promise<BoardView> => call<BoardView>('board.list', {})

/** The drawer of one ticket: its brief, its live log and its decisions. */
export const readTicket = (id: string): Promise<TicketDetail> => call<TicketDetail>('board.ticket', { id })

// The page acts as the person: the claim `you` names them, and the core records their id (#how-arch-identity).
const PERSON = 'you'

/** Puts a ready ticket before another ready ticket, or at the end of the order when none is named. */
export const reorderTicket = (id: string, before?: string): Promise<unknown> =>
  call('board.reorder', { id, actor: PERSON, ...(before === undefined ? {} : { before }) })

/** Archives a ticket with the reason that the person gave. The core refuses an empty one. */
export const archiveTicket = (id: string, reason: string): Promise<unknown> => call('board.archive', { id, reason, actor: PERSON })

/** Starts a ready ticket early inside an active run. The core refuses it outside a run. */
export const triggerTicket = (id: string): Promise<unknown> => call('board.trigger', { id, actor: PERSON })
