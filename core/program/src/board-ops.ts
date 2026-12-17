import { type BoardEvent, boardView, type BoardState, resolveTicket, type Ticket } from '@werk/board'
import type { LogEvent, MapState } from '@werk/map'
import { commit, event } from './board-write.ts'
import { isAlive } from './lock.ts'
import { placeTickets } from './place.ts'
import { OperationError, type OperationName, type Request, type Response } from '@werk/wire'
import { targetRefusal } from './target-check.ts'

/** What the board operations need from the core: the folded board, and an append that no other write interleaves with. */
export interface BoardAccess {
  root: string
  /** The decision log and the board log of the project, as paths: the ticket watch ties a change to a ticket only when they sit in one folder (#plan-ticket-watch-folder). */
  logPath: string
  boardPath: string
  read(): Promise<BoardState>
  /** The decision log as it is now, and its fold: a place reads the subtree's cards and their versions from them. */
  readMapEvents(): Promise<LogEvent[]>
  readMap(): Promise<MapState>
  /** Runs `fn` after every earlier write has ended. `fn` reads the board, checks, and appends through the function it is given. */
  write<T>(fn: (state: BoardState, append: (event: BoardEvent) => Promise<void>) => Promise<T>): Promise<T>
}

type BoardOps = 'board.list' | 'board.place' | 'board.move' | 'board.archive' | 'board.restore' | 'board.target' | 'board.set-target'
type Handlers = { [K in BoardOps]: (board: BoardAccess, request: Request<K>) => Promise<Response<K>> }

const need = (value: unknown, what: string): string => {
  if (typeof value !== 'string' || value.trim() === '') throw new OperationError(`${what} is missing`, 'bad-request')
  return value
}

const ticketOf = async (board: BoardAccess, id: string): Promise<Ticket> => (await board.read()).tickets.get(id) as Ticket

function find(state: BoardState, ref: string, byNumber: boolean): string {
  const found = resolveTicket(state, need(ref, 'the ticket'), { byNumber })
  if (!found.ok) throw new OperationError(found.error, 'refused')
  return found.id
}

export const boardHandlers: Handlers = {
  async 'board.list'(board) {
    return boardView(await board.read(), isAlive)
  },

  async 'board.move'(board, request) {
    const actor = need(request?.actor, 'the actor')
    const to = need(request?.to, 'the column')
    // The command line makes only the agent's moves, and an agent moves between blocked and ready (#pipe-ticket-moves).
    if (to !== 'blocked' && to !== 'ready') throw new OperationError(`an agent moves a ticket only to blocked or ready, not to ${to}`, 'refused')
    const id = await board.write(async (state, append) => {
      const id = find(state, request.id, false)
      await commit(state, append, event('board:moved', actor, { id, to, maker: 'agent', reason: request.reason ?? '' }))
      return id
    })
    return { ticket: await ticketOf(board, id) }
  },

  async 'board.archive'(board, request) {
    const actor = need(request?.actor, 'the actor')
    const { id, from } = await board.write(async (state, append) => {
      const id = find(state, request.id, false)
      const from = (state.tickets.get(id) as Ticket).column
      await commit(state, append, event('board:archived', actor, { id, reason: request.reason ?? '' }))
      return { id, from }
    })
    return { ticket: await ticketOf(board, id), from }
  },

  async 'board.restore'(board, request) {
    const actor = need(request?.actor, 'the actor')
    const id = await board.write(async (state, append) => {
      const id = find(state, request.id, true)
      await commit(state, append, event('board:restored', actor, { id, reason: request.reason ?? '' }))
      return id
    })
    return { ticket: await ticketOf(board, id) }
  },

  async 'board.place'(board, request) {
    const actor = need(request?.actor, 'the actor')
    return placeTickets(board, need(request.subtree, 'the subtree'), actor, request.ticket)
  },

  async 'board.target'(board) {
    return { target: (await board.read()).target ?? null }
  },

  async 'board.set-target'(board, request) {
    const actor = need(request?.actor, 'the actor')
    const path = need(request?.path, 'the path')
    const why = targetRefusal(board.root, path)
    if (why) throw new OperationError(why, 'refused')
    await board.write((state, append) => commit(state, append, event('board:target-set', actor, { path })))
    return { target: path }
  },
}

export const isBoardOperation = (name: OperationName): name is BoardOps => Object.hasOwn(boardHandlers, name)
