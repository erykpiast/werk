import { DEFAULT_CONVERSATION, nameProblem } from '@werk/chat'
import type { Card, MapState } from '@werk/map'
import { type BoardAccess, boardHandlers } from './board-ops.ts'
import type { ChatService } from './chat.ts'
import { OperationError, type OperationName, type Request, type Response } from '@werk/wire'

export interface OpContext {
  root: string
  folder: string
  readMap(): Promise<MapState>
  board: BoardAccess
  chat: ChatService
}

/** The conversation a request names, refused before any file is read when its name could point outside the chat folder. */
function conversationOf(request: { conversation?: string } | undefined): string {
  const name = request?.conversation ?? DEFAULT_CONVERSATION
  const problem = nameProblem(name)
  if (problem) throw new OperationError(problem, 'bad-request')
  return name
}

type Handlers = { [K in Exclude<OperationName, keyof typeof boardHandlers>]: (ctx: OpContext, request: Request<K>) => Promise<Response<K>> }

/** The operations of the core interface. Each one is a plain function of the folded map and its request. */
export const handlers: Handlers = {
  async 'core.info'(ctx) {
    return { folder: ctx.folder, root: ctx.root, pid: process.pid }
  },

  async 'map.show'(ctx, request) {
    if (typeof request?.id !== 'string' || request.id === '') throw new OperationError('map.show needs the id of a card', 'bad-request')
    const card: Card | undefined = (await ctx.readMap()).cards.get(request.id.replace(/^#/, ''))
    if (!card) throw new OperationError(`no card #${request.id.replace(/^#/, '')} in the map`, 'not-found')
    return { card }
  },

  async 'chat.send'(ctx, request) {
    const conversation = conversationOf(request)
    if (typeof request.message !== 'string' || request.message.trim() === '') throw new OperationError('chat.send needs a message', 'bad-request')
    if (request.card !== undefined && typeof request.card !== 'string')
      throw new OperationError('the open card must be the id of a card', 'bad-request')
    try {
      await ctx.chat.send(conversation, request.message, request.card)
    } catch (error) {
      throw new OperationError(`the agent could not start: ${(error as Error).message}`, 'agent')
    }
    return { conversation }
  },

  async 'chat.asks'(ctx) {
    return { asks: ctx.chat.asks() }
  },

  async 'chat.answer'(ctx, request) {
    if (typeof request?.id !== 'string' || request.id === '') throw new OperationError('chat.answer needs the id of a question', 'bad-request')
    await ctx.chat.answer(request.id, request.decision, request.answers)
    return { id: request.id, decision: request.decision }
  },

  async 'chat.read'(ctx, request) {
    const conversation = conversationOf(request)
    return { conversation, messages: ctx.chat.read(conversation) }
  },
}

export const isOperation = (name: string): name is OperationName => Object.hasOwn(handlers, name) || Object.hasOwn(boardHandlers, name)
