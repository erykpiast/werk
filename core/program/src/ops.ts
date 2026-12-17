import { DEFAULT_CONVERSATION, findQuote, imageLines, nameProblem, quoteProblem, resolveConvo, turnNameProblem } from '@werk/chat'
import type { Actor } from '@werk/identity-port'
import {
  headerIndex,
  findWork,
  firstTopCard,
  inboxNotes,
  amendMarked,
  deriveMarks,
  isHeld,
  isMissingFactRefusal,
  listMarks,
  marksOf,
  listRemoved,
  linksOf,
  type MapState,
  normalizeId,
  type Plan,
  planAccept,
  planAdd,
  planDiscard,
  planEdit,
  planKill,
  planKillState,
  planLink,
  planNote,
  planPropose,
  planQuote,
  planRederive,
  planReopen,
  planMove,
  planRemove,
  planRestore,
  planRetitle,
  planStatus,
  planUnlink,
  proofOf,
  Refusal,
  rollups,
  searchCards,
  termProblem,
  waitsOn,
} from '@werk/map'
import { type BoardAccess, boardHandlers } from './board-ops.ts'
import type { Attachments } from './attachments.ts'
import { type ChatService, TurnRefused } from './chat.ts'
import { type PipelineAccess, pipelineHandlers } from './pipeline-ops.ts'
import type { ReviewStarter } from './review.ts'
import { planHandlers } from './plan-ops.ts'
import { type RunAccess, runHandlers } from './run-ops.ts'
import { OperationError, type OperationName, type Request, type Response, type ShownLink, type WhoCalls } from '@werk/wire'

export interface OpContext {
  root: string
  folder: string
  readMap(): Promise<MapState>
  /** Plans a write against the folded map, checks every event, then appends all of them or none. */
  write(who: WhoCalls, plan: (state: MapState, actor: Actor) => Plan): Promise<{ lines: string[] }>
  board: BoardAccess
  pipeline: PipelineAccess
  run: RunAccess
  chat: ChatService
  review: ReviewStarter
  attachments: Attachments
}

/** The conversation a request names, refused before any file is read when its name could point outside the chat folder. */
function conversationOf(request: { conversation?: string } | undefined): string {
  const name = request?.conversation ?? DEFAULT_CONVERSATION
  const problem = nameProblem(name)
  if (problem) throw new OperationError(problem, 'bad-request')
  return name
}

type Handlers = {
  [K in Exclude<OperationName, keyof typeof boardHandlers | keyof typeof pipelineHandlers | keyof typeof runHandlers | keyof typeof planHandlers>]: (
    ctx: OpContext,
    request: Request<K>,
  ) => Promise<Response<K>>
}

/** The operations of the core interface. Each one is a plain function of the folded map and its request. */
export const handlers: Handlers = {
  async 'core.info'(ctx) {
    return { folder: ctx.folder, root: ctx.root, pid: process.pid }
  },

  async 'map.index'(ctx) {
    return { nodes: headerIndex(await ctx.readMap()) }
  },

  async 'map.show'(ctx, request) {
    if (request?.id !== undefined && (typeof request.id !== 'string' || request.id === ''))
      throw new OperationError('map.show needs the id of a card', 'bad-request')
    const state = await ctx.readMap()
    const id = request?.id === undefined ? firstTopCard(state)?.id : normalizeId(request.id)
    if (id === undefined) throw new OperationError('the map holds no card', 'not-found')
    const out = state.removals.find((removal) => removal.nodes.includes(id))
    if (out) {
      const via = out.id === id ? '' : ` with #${out.id}`
      throw new OperationError(`#${id} is removed${via}: werk restore ${out.id} brings it back`, 'not-found')
    }
    const card = state.cards.get(id)
    if (!card) throw new OperationError(`no card #${id} in the map`, 'not-found')
    const marks = deriveMarks(state)
    const counts = rollups(state, marks)
    const links: ShownLink[] = linksOf(state, id).map((link) => ({ ...link, held: isHeld(state, link) }))
    // A child refines its parent through the parent field, not a stored link. Each child is an incoming refines row, with its rollup when it is real.
    for (const each of state.order) {
      const child = state.cards.get(each)
      if (child?.parent !== id || child.kind !== 'card') continue
      const rollup = counts.get(each)
      links.push({ from: each, to: id, type: 'refines', why: '', held: child.ghost, ...(rollup ? { rollup } : {}) })
    }
    return {
      card,
      links,
      warnings: state.setAside,
      waitsOn: waitsOn(state, id, marks),
      marks: marksOf(state, id),
      proof: proofOf(state, id),
      rollup: counts.get(id) ?? null,
    }
  },

  async 'map.search'(ctx, request) {
    const terms = request?.terms ?? []
    for (const term of terms) {
      const problem = typeof term === 'string' ? termProblem(term) : 'a term is text'
      if (problem) throw new OperationError(problem, 'bad-request')
    }
    const statuses = request?.statuses ?? []
    for (const status of statuses)
      if (!['open', 'proto', 'decided'].includes(status))
        throw new OperationError(`${JSON.stringify(status)} is not a status: open, proto or decided`, 'bad-request')
    const state = await ctx.readMap()
    const under = request?.under === undefined ? undefined : normalizeId(request.under)
    if (under !== undefined && !state.cards.has(under)) throw new OperationError(`no card #${under} in the map`, 'not-found')
    return { matches: searchCards(state, { terms, statuses, under }), warnings: state.setAside }
  },

  async 'map.find'(ctx, request) {
    if (request?.id !== undefined && (typeof request.id !== 'string' || request.id === ''))
      throw new OperationError('map.find needs the id of a card', 'bad-request')
    const state = await ctx.readMap()
    const id = request?.id === undefined ? undefined : normalizeId(request.id)
    if (id !== undefined && !state.cards.has(id)) throw new OperationError(`no card #${id} in the map`, 'not-found')
    const cards = findWork(state, id).map(({ id, title, status }) => ({ id, title, status }))
    return { cards, warnings: state.setAside }
  },
  'map.add': (ctx, request) => ctx.write(request, () => planAdd(request)),
  'map.link': (ctx, request) => ctx.write(request, (state) => planLink(state, request)),
  'map.unlink': (ctx, request) => ctx.write(request, () => planUnlink(request)),
  'map.move': (ctx, request) => ctx.write(request, () => planMove(request)),
  'map.retitle': (ctx, request) => ctx.write(request, () => planRetitle(request)),
  'map.edit': (ctx, request) => ctx.write(request, () => planEdit(request)),
  'map.status': (ctx, request) => ctx.write(request, () => planStatus(request)),
  'map.reopen': (ctx, request) => ctx.write(request, (state) => planReopen(state, request)),
  'map.rederive': (ctx, request) => ctx.write(request, (state) => planRederive(state, request)),
  async 'map.stale'(ctx, request) {
    const state = await ctx.readMap()
    const id = request?.id === undefined ? undefined : normalizeId(request.id)
    if (id !== undefined && !state.cards.has(id)) throw new OperationError(`no card #${id} in the map`, 'not-found')
    return { entries: listMarks(state, id) }
  },
  'map.kill': (ctx, request) => ctx.write(request, () => planKill(request)),
  'map.kill-state': (ctx, request) => ctx.write(request, () => planKillState(request)),
  'map.say': (ctx, request) => ctx.write(request, () => planNote(request)),
  'map.quote': (ctx, request) => {
    const conversation = conversationOf(request)
    if (typeof request.card !== 'string' || request.card === '') throw new OperationError('map.quote needs the id of the citing card', 'bad-request')
    if (typeof request.text !== 'string') throw new OperationError('map.quote needs the words', 'bad-request')
    const match = findQuote(ctx.chat.readAll(conversation), request.text)
    return ctx.write(request, (state) => {
      const problem = quoteProblem(match, conversation)
      if (match.found !== 'one' || problem !== undefined) throw new Refusal(problem ?? 'the words were not found')
      const { line } = match
      return planQuote(state, {
        card: request.card,
        text: request.text,
        conversation,
        session: line.session,
        message: match.message,
        start: match.start,
        end: match.end,
        speaker: line.speaker,
        time: line.at,
      })
    })
  },
  'map.propose': (ctx, request) => ctx.write(request, () => planPropose(request)),
  'map.discard': (ctx, request) => ctx.write(request, (state) => planDiscard(state, request)),

  'map.remove': (ctx, request) => ctx.write(request, (state, actor) => planRemove(state, request, actor.kind === 'person')),
  'map.restore': (ctx, request) => ctx.write(request, (state) => planRestore(state, request)),

  async 'map.inbox'(ctx, request) {
    const since = request?.since ?? 1
    const count = request?.count ?? 20
    for (const [name, value] of [
      ['since', since],
      ['count', count],
    ] as const)
      if (!Number.isInteger(value) || value < 1) throw new OperationError(`${name} is a whole number from 1`, 'bad-request')
    return { notes: inboxNotes(await ctx.readMap(), since, count) }
  },

  async 'map.removed'(ctx) {
    return { removals: listRemoved(await ctx.readMap()) }
  },

  // Only the person accepts. The call is a claim that the person asked for it.
  // The accept of an amend starts a reviewer for the cards it marked, and returns without waiting for it (#map-review-start).
  // A refusal for missing facts has a code of its own, so that the page sends it to the chat and shows no warning (#ui-accept-refusal).
  async 'map.accept'(ctx, request) {
    let amend = false
    const answer = await ctx
      .write(request, (state, actor) => {
        if (actor.kind !== 'person')
          throw new Refusal('only the person accepts a ghost: run the call again with --actor you when the person asked for it')
        const card = state.cards.get(normalizeId(request.id))
        amend = card !== undefined && !card.ghost && card.status === 'decided' && card.pending?.kind === 'words'
        return planAccept(state, request)
      })
      .catch((error: unknown) => {
        if (error instanceof OperationError && error.code === 'refused' && isMissingFactRefusal(error.message))
          throw new OperationError(error.message, 'missing-fact')
        throw error
      })
    if (amend) {
      const id = normalizeId(request.id)
      const cards = amendMarked(await ctx.readMap(), id)
      if (cards.length > 0) await ctx.review.start(id, cards)
    }
    return answer
  },

  async 'chat.send'(ctx, request) {
    const conversation = conversationOf(request)
    if (typeof request.message !== 'string' || request.message.trim() === '') throw new OperationError('chat.send needs a message', 'bad-request')
    if (request.card !== undefined && typeof request.card !== 'string')
      throw new OperationError('the open card must be the id of a card', 'bad-request')
    if (request.via !== undefined && request.via !== 'next-button' && request.via !== 'map')
      throw new OperationError('the way a message was sent can only be next-button or map', 'bad-request')
    if (request.turn !== undefined) {
      const problem = turnNameProblem(request.turn)
      if (problem) throw new OperationError(problem, 'bad-request')
    }
    const images = request.images ?? []
    if (!Array.isArray(images) || images.some((image) => typeof image?.token !== 'string' || typeof image.name !== 'string'))
      throw new OperationError('the images must each carry a token and a stored name', 'bad-request')
    // A name that the server never stored is refused before any turn starts (#chat-images).
    const lines = imageLines(images.map((image) => ({ token: image.token, path: ctx.attachments.pathOf(image.name) })))
    try {
      return { conversation, turn: await ctx.chat.send(conversation, request.message, request.card, request.turn, lines, request.via) }
    } catch (error) {
      if (error instanceof TurnRefused) throw new OperationError(error.message, 'bad-request')
      throw new OperationError(`the agent could not start: ${(error as Error).message}`, 'agent')
    }
  },

  async 'chat.interrupt'(ctx, request) {
    const conversation = conversationOf(request)
    return { conversation, stopped: ctx.chat.interrupt(conversation) }
  },

  async 'chat.commands'(ctx, request) {
    const conversation = conversationOf(request)
    return { conversation, commands: ctx.chat.commands(conversation) }
  },

  async 'chat.convos'(ctx) {
    return { convos: ctx.chat.conversations() }
  },

  async 'chat.recall'(ctx, request) {
    if (typeof request?.reference !== 'string' || request.reference === '')
      throw new OperationError('chat.recall needs a session, card or conversation', 'bad-request')
    const found = resolveConvo(ctx.chat.conversations(), request.reference)
    if (!found.ok) throw new OperationError(found.error, found.error.includes(' fits ') ? 'ambiguous' : 'not-found')
    return { convo: found.convo, messages: ctx.chat.readAll(found.convo.name) }
  },

  async 'chat.asks'(ctx) {
    return { asks: ctx.chat.asks() }
  },

  async 'chat.answer'(ctx, request) {
    if (typeof request?.id !== 'string' || request.id === '') throw new OperationError('chat.answer needs the id of a question', 'bad-request')
    await ctx.chat.answer(request.id, request.decision, request.answers)
    return { id: request.id, decision: request.decision }
  },

  async 'chat.model'(ctx, request) {
    const conversation = conversationOf(request)
    return { conversation, settings: await ctx.chat.setModel(conversation, request?.model, request?.advisor) }
  },

  async 'chat.effort'(ctx, request) {
    const conversation = conversationOf(request)
    return { conversation, settings: await ctx.chat.setEffort(conversation, request?.effort) }
  },

  async 'chat.clear'(ctx, request) {
    const conversation = conversationOf(request)
    return { conversation, settings: await ctx.chat.clear(conversation) }
  },

  async 'chat.read'(ctx, request) {
    const conversation = conversationOf(request)
    return { conversation, ...ctx.chat.read(conversation) }
  },
}

export const isOperation = (name: string): name is OperationName =>
  Object.hasOwn(handlers, name) ||
  Object.hasOwn(boardHandlers, name) ||
  Object.hasOwn(pipelineHandlers, name) ||
  Object.hasOwn(runHandlers, name) ||
  Object.hasOwn(planHandlers, name)
