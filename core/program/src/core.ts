import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { type BoardEvent, boardView, foldBoard } from '@werk/board'
import { createLocalIdentity } from '@werk/identity-local'
import {
  applyChecked,
  type CardView,
  cardView,
  createMapRegistry,
  deriveMarks,
  foldEvents,
  headerIndex,
  type LogEvent,
  type MapState,
  missingCard,
  Refusal,
} from '@werk/map'
import { foldPipeline, type PipelineEvent } from '@werk/pipeline'
import { createFileStore } from '@werk/store-file'
import type { LogStore, StoredEvent } from '@werk/store-port'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import {
  encodeBoardFrame,
  encodeChangeFrame,
  encodeChatFrame,
  encodeFrame,
  encodePipelineFrame,
  ATTACHMENTS_PATH,
  EVENTS_PATH,
  fail,
  needsToken,
  ok,
  OperationError,
  operationOf,
  resumePosition,
  TOKEN_HEADER,
} from '@werk/wire'
import { IMAGE_TOO_LARGE, MAX_IMAGE_BYTES } from '@werk/chat'
import { type Attachments, createAttachments } from './attachments.ts'
import { isLoopbackHost } from './net.ts'
import { acquireLockWaiting, type CoreLock, isAlive, releaseLock, setLockPort } from './lock.ts'
import { mapPaths } from './mapfolder.ts'
import { type ProbeOptions, startProbe } from './connection.ts'
import { ticketDetail } from './board-detail.ts'
import { type BoardAccess, boardHandlers, isBoardOperation } from './board-ops.ts'
import { ensureIgnoreRules } from './pipeline-files.ts'
import { isPipelineOperation, type PipelineAccess, pipelineHandlers } from './pipeline-ops.ts'
import { isPlanOperation, buildOffer, planHandlers } from './plan-ops.ts'
import { isRunOperation, type RunAccess, recoverDeadBuilds, runHandlers } from './run-ops.ts'
import { createTicketWatch, type TicketWatch } from './ticket-watch.ts'
import { createWorkerHost, type WorkerHost } from './worker-host.ts'
import { isAlive as processAlive } from './lock.ts'
import { parseReviewRecord, underReview } from './review-live.ts'
import { createReviewStarter, type ReviewOptions, type ReviewStarter } from './review.ts'
import { type ChatOptions, type ChatService, createChatService } from './chat.ts'
import { handlers, isOperation, type OpContext } from './ops.ts'
import { createWeb, type Web } from './web.ts'

export interface CoreOptions {
  root: string
  /** The ports to try, in order. */
  ports: number[]
  /** How long a start waits for a live holder of the map's lock. */
  lockWaitMs?: number
  /** The core stops after this long with no request and no open event stream. */
  idleExitMs?: number
  /** How the chat's agent runs. */
  chat?: ChatOptions
  /** Dev mode: the core runs Vite for the client. A built werk serves the built client (#how-dev-loop). */
  dev?: boolean
  /** The folder of the built client. */
  dist?: string
  /** How the reviewer of stale cards runs: the runner and the agent program. */
  review?: Pick<ReviewOptions, 'runner' | 'command'>
  /** The probe of the model provider, whose answer the server writes to the shared connection status. Only a server that serves starts it (#build-offline-status). */
  probe?: ProbeOptions
  /** The repository of the pipeline code that runs, for the stamp. It is werk's own repository unless a test names another. */
  codeRepo?: string
}

export interface Core {
  readonly url: string
  readonly port: number
  /** The token that a request which changes state must carry. It lives in this process only. */
  readonly token: string
  /** Appends events, then tells every open event stream. This is the one write path of the core. */
  append(events: StoredEvent[]): Promise<void>
  /** Resolves when the core has stopped. */
  readonly closed: Promise<void>
  stop(): Promise<void>
}

export class CoreLockedError extends Error {
  constructor(readonly holder: CoreLock) {
    super(`another werk server already serves this map${holder.port ? ` at http://127.0.0.1:${holder.port}` : ''} (process ${holder.pid})`)
  }
}

interface Subscriber {
  sent: number
  chain: Promise<void>
  send(): void
  /** Queues text after the frames already queued. */
  push(text: string): void
  close(): void
}

interface CoreState {
  root: string
  store: LogStore
  boardStore: LogStore
  pipelineStore: LogStore
  /** The repository of the pipeline code that runs. */
  codeRepo: string
  /** The end of the latest pipeline write, so a write starts only after the one before it ended. */
  pipelineChain: Promise<unknown>
  /** The end of the latest board write, so a write starts only after the one before it ended. */
  boardChain: Promise<unknown>
  subscribers: Set<Subscriber>
  /** Runs one job at a time, so a write plans against the map that the write before it left. */
  queue<T>(job: () => Promise<T>): Promise<T>
  /** The ticket watch: runs at start and each time the decision log grows (#plan-ticket-watch). */
  watch: TicketWatch
  token: string
  chat: ChatService
  review: ReviewStarter
  attachments: Attachments
  /** Starts and stops the pipeline worker of each run. */
  workers: WorkerHost
  web: Web
  touch(): void
}

interface Guard {
  root: string
  state: CoreState
  server: Bun.Server<unknown>
  core: Core
}

/** werk's own repository: the program sits three folders below its top. */
const WERK_REPO = join(import.meta.dir, '..', '..', '..')

const registry = createMapRegistry()
const identity = createLocalIdentity()
/** Live cores of this process by folder. It lives on the global object, so a hot reload of this module still sees it. */
const liveCores = (): Map<string, Guard> => {
  const g = globalThis as { __werkCores?: Map<string, Guard> }
  g.__werkCores ??= new Map()
  return g.__werkCores
}

async function readMap(store: LogStore): Promise<MapState> {
  return foldEvents((await store.read()).events as LogEvent[], registry)
}

/** Appends events and tells every open event stream. */
async function appendAndNotify(state: CoreState, events: StoredEvent[]): Promise<void> {
  await state.store.append(events)
  for (const sub of state.subscribers) {
    sub.send()
    // A bare signal: a page reads the card again, and the signal holds no data.
    sub.push(encodeChangeFrame())
  }
  await state.watch.run()
  // A build whose process died while no server watched is ended and started again from its branch (#build-died).
  void recoverDeadBuilds({ board: boardAccess(state), workers: state.workers, write: writeThrough(state) }).catch(() => {})
}

/** The one write path: plan against the folded map, check every event in order, then append all of them or none. */
function writeThrough(state: CoreState): OpContext['write'] {
  return (who, plan) =>
    state.queue(async () => {
      try {
        const map = await readMap(state.store)
        const actor = identity.actorFor(who)
        const { events, lines } = plan(map, actor)
        const at = new Date().toISOString()
        const session = who.session ? { session: who.session } : {}
        const stamped: LogEvent[] = events.map((event) => ({ ...event, at, actor: actor.id, ...session }))
        applyChecked(map, stamped, registry)
        await appendAndNotify(state, stamped)
        return { lines }
      } catch (error) {
        if (error instanceof Refusal) throw new OperationError(error.message, 'refused')
        throw error
      }
    })
}

function eventStream(state: CoreState, from: number): Response {
  const encoder = new TextEncoder()
  let sub: Subscriber
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      sub = {
        sent: from,
        chain: Promise.resolve(),
        send() {
          sub.chain = sub.chain.then(async () => {
            const { events } = await state.store.read(sub.sent)
            for (const event of events) controller.enqueue(encoder.encode(encodeFrame(++sub.sent, event)))
          })
        },
        push(text) {
          sub.chain = sub.chain.then(() => {
            try {
              controller.enqueue(encoder.encode(text))
            } catch {
              // The stream closed while the update waited.
            }
          })
        },
        close: () => controller.close(),
      }
      state.subscribers.add(sub)
      controller.enqueue(encoder.encode(': open\n\n'))
      sub.send()
    },
    cancel() {
      state.subscribers.delete(sub)
    },
  })
  return new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } })
}

function tokenMatches(given: string | null, token: string): boolean {
  if (given === null || given.length !== token.length) return false
  return timingSafeEqual(Buffer.from(given), Buffer.from(token))
}

function boardAccess(state: CoreState): BoardAccess {
  const read = async () => foldBoard((await state.boardStore.read()).events as BoardEvent[])
  return {
    root: state.root,
    logPath: mapPaths(state.root).log,
    boardPath: mapPaths(state.root).board,
    read,
    readMapEvents: async () => (await state.store.read()).events as LogEvent[],
    readMap: () => readMap(state.store),
    readPipeline: async () => foldPipeline((await state.pipelineStore.read()).events as PipelineEvent[]),
    write(fn) {
      const run = state.boardChain.then(async () =>
        fn(await read(), async (event) => {
          await state.boardStore.append([event])
          // A bare signal: a board view reads the board again (#ui-board).
          for (const sub of state.subscribers) sub.push(encodeBoardFrame())
        }),
      )
      state.boardChain = run.catch(() => {})
      return run
    },
  }
}

function pipelineAccess(state: CoreState): PipelineAccess {
  const read = async () => foldPipeline((await state.pipelineStore.read()).events as PipelineEvent[])
  return {
    root: state.root,
    repo: state.codeRepo,
    read,
    write(fn) {
      const run = state.pipelineChain.then(async () => {
        // The first write adds the ignore rules of the detail files if the project lacks them (#ms-store-detail).
        ensureIgnoreRules(mapPaths(state.root))
        return fn(await read(), async (event) => {
          const position = await state.pipelineStore.append([event])
          // A bare signal: no event in it, so a view reads the pipeline log again.
          for (const sub of state.subscribers) sub.push(encodePipelineFrame())
          return position
        })
      })
      state.pipelineChain = run.catch(() => {})
      return run
    },
  }
}

/** Stores the image that the body holds. The size is checked before the body is read when the request names it, and again on the bytes. */
async function uploadImage(state: CoreState, req: Response | Request): Promise<Response> {
  const json = (body: unknown, status = 200) => Response.json(body, { status })
  const claimed = Number(req.headers.get('content-length'))
  if (Number.isFinite(claimed) && claimed > MAX_IMAGE_BYTES) return json(fail(IMAGE_TOO_LARGE, 'bad-request'), 400)
  try {
    return json(ok({ name: state.attachments.store(new Uint8Array(await req.arrayBuffer())) }))
  } catch (error) {
    if (error instanceof OperationError) return json(fail(error.message, error.code), 400)
    throw error
  }
}

/** Serves a stored image by its plain name. Any other name answers not found, so nothing outside the folder is served. */
function readImage(state: CoreState, name: string): Response {
  let plain: string
  try {
    plain = decodeURIComponent(name)
  } catch {
    return new Response('not found', { status: 404 })
  }
  const image = state.attachments.read(plain)
  if (!image) return new Response('not found', { status: 404 })
  return new Response(Bun.file(image.path), {
    headers: { 'content-type': image.type, 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' },
  })
}

/** The card page with its under-review mark: the reviewer's record names the card, its process is alive and the card is still stale (#map-review-live). */
function withReview(state: CoreState, view: CardView | undefined, map: MapState): CardView | undefined {
  if (!view?.hero.stale) return view
  const path = mapPaths(state.root).reviewLive
  const record = parseReviewRecord(existsSync(path) ? readFileSync(path, 'utf8') : undefined)
  const reviewing = underReview(record, processAlive, new Set(deriveMarks(map).stale)).has(view.hero.id)
  return reviewing ? { ...view, hero: { ...view.hero, reviewing } } : view
}

function makeFetch(state: CoreState) {
  const ctx: OpContext = {
    root: state.root,
    folder: basename(state.root),
    readMap: () => readMap(state.store),
    write: writeThrough(state),
    board: boardAccess(state),
    pipeline: pipelineAccess(state),
    run: { board: boardAccess(state), workers: state.workers, write: writeThrough(state) },
    chat: state.chat,
    review: state.review,
    attachments: state.attachments,
  }
  const json = (body: unknown, status = 200) => Response.json(body, { status })

  return async (req: Request, server: Bun.Server<unknown>): Promise<Response> => {
    state.touch()
    if (!isLoopbackHost(req.headers.get('host'))) return new Response('forbidden: the Host name is not this machine', { status: 403 })
    const url = new URL(req.url)
    // Checked before routing, so a route added later is covered without a check of its own.
    if (needsToken(req.method, url.pathname) && !tokenMatches(req.headers.get(TOKEN_HEADER), state.token)) {
      return new Response('forbidden: this request needs the server token', { status: 403 })
    }

    if (url.pathname === ATTACHMENTS_PATH && req.method === 'POST') return uploadImage(state, req)
    if (req.method === 'GET' && url.pathname.startsWith(`${ATTACHMENTS_PATH}/`))
      return readImage(state, url.pathname.slice(ATTACHMENTS_PATH.length + 1))

    if (req.method === 'GET' && url.pathname !== EVENTS_PATH) {
      const answer = await state.web.handle(req, state.token, {
        index: async () => headerIndex(await readMap(state.store)),
        card: async (id) => withReview(state, cardView(await readMap(state.store), id), await readMap(state.store)),
        missing: async (id) => missingCard(await readMap(state.store), id),
        board: async () => boardView(await ctx.board.read(), isAlive),
        build: async (id) => {
          const map = await readMap(state.store)
          const card = map.cards.get(id)
          if (card?.kind !== 'card' || card.ghost || card.status !== 'decided') return undefined
          return buildOffer(ctx.run, id).catch(() => undefined)
        },
        ticket: async (id) => {
          const board = await ctx.board.read()
          const ticket = board.tickets.get(id)
          return ticket && ticketDetail(state.root, board, await readMap(state.store), await ctx.board.readPipeline(), ticket)
        },
      })
      if (answer) return answer
    }

    if (req.method === 'GET' && url.pathname === EVENTS_PATH) {
      server.timeout(req, 0)
      return eventStream(state, resumePosition(url.searchParams.get('from'), req.headers.get('last-event-id')))
    }

    const name = operationOf(url.pathname)
    if (req.method !== 'POST' || !name) return new Response('not found', { status: 404 })
    if (!isOperation(name)) return json(fail(`no operation ${name}`, 'no-operation'), 404)
    try {
      const text = await req.text()
      const request = text ? JSON.parse(text) : {}
      // The handler table is keyed by name, so a request of the right shape for that name is the handler's own check.
      const handler = isBoardOperation(name)
        ? (c: OpContext, r: unknown) => (boardHandlers[name] as (b: BoardAccess, r: unknown) => Promise<unknown>)(c.board, r)
        : isPipelineOperation(name)
          ? (c: OpContext, r: unknown) => (pipelineHandlers[name] as (p: PipelineAccess, r: unknown) => Promise<unknown>)(c.pipeline, r)
          : isRunOperation(name)
            ? (c: OpContext, r: unknown) => (runHandlers[name] as (a: RunAccess, r: unknown) => Promise<unknown>)(c.run, r)
            : isPlanOperation(name)
              ? (c: OpContext, r: unknown) => (planHandlers[name] as (a: RunAccess, r: unknown) => Promise<unknown>)(c.run, r)
              : (handlers[name] as (c: OpContext, r: unknown) => Promise<unknown>)
      return json(ok(await handler(ctx, request)))
    } catch (error) {
      if (error instanceof OperationError) return json(fail(error.message, error.code), error.code === 'not-found' ? 404 : 400)
      if (error instanceof SyntaxError) return json(fail('the request body is not JSON', 'bad-request'), 400)
      console.error(`werk: ${name} failed:`, error)
      return json(fail('internal error', 'internal'), 500)
    }
  }
}

/**
 * Starts the core for the map at a folder: the typed calls and the event stream on one port of this machine.
 * In development, a hot reload runs this again in the same process; it then swaps in the new handler and keeps the live server.
 */
export async function startCore(options: CoreOptions): Promise<Core> {
  const live = liveCores().get(options.root)
  // Only a hot reload reuses the live server: a second start in a process that did not reload is a second server, and the lock refuses it.
  if (live && process.execArgv.includes('--hot')) {
    live.server.reload({ fetch: makeFetch(live.state) })
    console.log(`werk: reusing the live server at ${live.core.url} (process ${process.pid})`)
    return live.core
  }

  const taken = await acquireLockWaiting(options.root, process.pid, options.lockWaitMs)
  if (!taken.ok) throw new CoreLockedError(taken.holder)

  let idleTimer: ReturnType<typeof setTimeout> | undefined
  let tail: Promise<unknown> = Promise.resolve()
  let finish: () => void = () => {}
  const closed = new Promise<void>((resolve) => (finish = resolve))
  const subscribers = new Set<Subscriber>()
  const store = createFileStore(mapPaths(options.root).log)
  const web = await createWeb({
    dev: options.dev ?? false,
    dist: options.dist,
    onClientChange() {
      for (const sub of subscribers) sub.push('event: reload\ndata: \n\n')
    },
  }).catch((error) => {
    releaseLock(options.root, process.pid)
    throw error
  })
  const state: CoreState = {
    root: options.root,
    store,
    boardStore: createFileStore(mapPaths(options.root).board),
    boardChain: Promise.resolve(),
    pipelineStore: createFileStore(mapPaths(options.root).pipelineLog),
    pipelineChain: Promise.resolve(),
    codeRepo: options.codeRepo ?? WERK_REPO,
    subscribers,
    queue(job) {
      const run = tail.then(job, job)
      tail = run.catch(() => undefined)
      return run
    },
    token: randomBytes(24).toString('hex'),
    watch: { run: () => Promise.resolve() },
    workers: createWorkerHost(options.root),
    attachments: createAttachments(mapPaths(options.root).attachments),
    web,
    chat: createChatService(
      options.root,
      (update) => {
        const frame = encodeChatFrame(update)
        for (const sub of subscribers) sub.push(frame)
      },
      () => readMap(store),
      options.chat,
    ),
    review: createReviewStarter(options.root, () => readMap(store), {
      ...options.review,
      // A bare signal: a page reads the card again, and the under-review tag goes when the process is gone.
      onEnd() {
        for (const sub of subscribers) sub.push(encodeChangeFrame())
      },
    }),
    touch() {
      if (!options.idleExitMs) return
      clearTimeout(idleTimer)
      idleTimer = setTimeout(() => {
        if (state.subscribers.size > 0 || state.chat.busy() || state.workers.busy()) return state.touch()
        void core.stop()
      }, options.idleExitMs)
    },
  }

  let server: Bun.Server<unknown> | undefined
  let lastError: unknown
  for (const port of options.ports) {
    try {
      server = Bun.serve({ hostname: '127.0.0.1', port, fetch: makeFetch(state) })
      break
    } catch (error) {
      lastError = error
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') break
    }
  }
  if (!server) {
    await web.close()
    releaseLock(options.root, process.pid)
    throw new Error(`cannot listen on a port of this machine: ${(lastError as Error)?.message ?? 'no port to try'}`)
  }
  const listening = server
  // The watch compares the tickets with the log once as the project opens, so a change made while no server ran is caught here (#plan-ticket-watch).
  state.watch = createTicketWatch(boardAccess(state))
  await state.watch.run()
  const port = listening.port as number
  setLockPort(options.root, process.pid, port)

  const probe = options.probe ? startProbe(options.root, options.probe) : undefined
  const releaseOnExit = () => releaseLock(options.root, process.pid)
  process.once('exit', releaseOnExit)

  let stopped: Promise<void> | undefined
  const core: Core = {
    url: `http://127.0.0.1:${port}`,
    port,
    token: state.token,
    closed,
    append: (events) => state.queue(() => appendAndNotify(state, events)),
    stop() {
      stopped ??= (async () => {
        clearTimeout(idleTimer)
        probe?.stop()
        // A worker stops first, while the board still takes the writes that put its tickets back.
        await state.workers.stopAll()
        await state.chat.stop()
        await state.web.close()
        for (const sub of state.subscribers) sub.close()
        state.subscribers.clear()
        await listening.stop(true)
        releaseLock(options.root, process.pid)
        process.off('exit', releaseOnExit)
        liveCores().delete(options.root)
        finish()
      })()
      return stopped
    },
  }
  liveCores().set(options.root, { root: options.root, state, server: listening, core })
  state.touch()
  return core
}
