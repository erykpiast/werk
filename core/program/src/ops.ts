import type { Actor } from '@werk/identity-port'
import {
  isHeld,
  linksOf,
  type MapState,
  normalizeId,
  type Plan,
  planAccept,
  planAdd,
  planDiscard,
  planEdit,
  planLink,
  planMove,
  planRetitle,
  planUnlink,
  Refusal,
} from '@werk/map'
import { OperationError, type OperationName, type Request, type Response, type WhoCalls } from '@werk/wire'

export interface OpContext {
  root: string
  folder: string
  readMap(): Promise<MapState>
  /** Plans a write against the folded map, checks every event, then appends all of them or none. */
  write(who: WhoCalls, plan: (state: MapState, actor: Actor) => Plan): Promise<{ lines: string[] }>
}

type Handlers = { [K in OperationName]: (ctx: OpContext, request: Request<K>) => Promise<Response<K>> }

/** The operations of the core interface. Each one is a plain function of the folded map and its request. */
export const handlers: Handlers = {
  async 'core.info'(ctx) {
    return { folder: ctx.folder, root: ctx.root, pid: process.pid }
  },

  async 'map.show'(ctx, request) {
    if (typeof request?.id !== 'string' || request.id === '') throw new OperationError('map.show needs the id of a card', 'bad-request')
    const state = await ctx.readMap()
    const id = normalizeId(request.id)
    const card = state.cards.get(id)
    if (!card) throw new OperationError(`no card #${id} in the map`, 'not-found')
    const links = linksOf(state, id).map((link) => ({ ...link, held: isHeld(state, link) }))
    return { card, links, warnings: state.setAside }
  },

  'map.add': (ctx, request) => ctx.write(request, () => planAdd(request)),
  'map.link': (ctx, request) => ctx.write(request, (state) => planLink(state, request)),
  'map.unlink': (ctx, request) => ctx.write(request, () => planUnlink(request)),
  'map.move': (ctx, request) => ctx.write(request, () => planMove(request)),
  'map.retitle': (ctx, request) => ctx.write(request, () => planRetitle(request)),
  'map.edit': (ctx, request) => ctx.write(request, () => planEdit(request)),
  'map.discard': (ctx, request) => ctx.write(request, (state) => planDiscard(state, request)),

  // Only the person accepts. The call is a claim that the person asked for it.
  'map.accept': (ctx, request) =>
    ctx.write(request, (state, actor) => {
      if (actor.kind !== 'person')
        throw new Refusal('only the person accepts a ghost: run the call again with --actor you when the person asked for it')
      return planAccept(state, request)
    }),
}

export const isOperation = (name: string): name is OperationName => Object.hasOwn(handlers, name)
