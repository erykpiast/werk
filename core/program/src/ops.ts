import type { Card, MapState } from '@werk/map'
import { OperationError, type OperationName, type Request, type Response } from '@werk/wire'

export interface OpContext {
  root: string
  folder: string
  readMap(): Promise<MapState>
}

type Handlers = { [K in OperationName]: (ctx: OpContext, request: Request<K>) => Promise<Response<K>> }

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
}

export const isOperation = (name: string): name is OperationName => Object.hasOwn(handlers, name)
