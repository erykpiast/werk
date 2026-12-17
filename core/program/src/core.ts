import { basename } from 'node:path'
import { createLocalIdentity } from '@werk/identity-local'
import { applyChecked, createMapRegistry, foldEvents, type LogEvent, type MapState, Refusal } from '@werk/map'
import { createFileStore } from '@werk/store-file'
import type { LogStore, StoredEvent } from '@werk/store-port'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { encodeFrame, EVENTS_PATH, fail, needsToken, ok, OperationError, operationOf, resumePosition, TOKEN_HEADER, TOKEN_META } from '@werk/wire'
import { isLoopbackHost } from './net.ts'
import { acquireLockWaiting, type CoreLock, releaseLock, setLockPort } from './lock.ts'
import { mapPaths } from './mapfolder.ts'
import { handlers, isOperation, type OpContext } from './ops.ts'

export interface CoreOptions {
  root: string
  /** The ports to try, in order. */
  ports: number[]
  /** How long a start waits for a live holder of the map's lock. */
  lockWaitMs?: number
  /** The core stops after this long with no request and no open event stream. */
  idleExitMs?: number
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
  close(): void
}

interface CoreState {
  root: string
  store: LogStore
  subscribers: Set<Subscriber>
  /** Runs one job at a time, so a write plans against the map that the write before it left. */
  queue<T>(job: () => Promise<T>): Promise<T>
  token: string
  touch(): void
}

interface Guard {
  root: string
  state: CoreState
  server: Bun.Server<unknown>
  core: Core
}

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
  for (const sub of state.subscribers) sub.send()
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

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

function tokenMatches(given: string | null, token: string): boolean {
  if (given === null || given.length !== token.length) return false
  return timingSafeEqual(Buffer.from(given), Buffer.from(token))
}

function makeFetch(state: CoreState) {
  const ctx: OpContext = { root: state.root, folder: basename(state.root), readMap: () => readMap(state.store), write: writeThrough(state) }
  const json = (body: unknown, status = 200) => Response.json(body, { status })

  return async (req: Request, server: Bun.Server<unknown>): Promise<Response> => {
    state.touch()
    if (!isLoopbackHost(req.headers.get('host'))) return new Response('forbidden: the Host name is not this machine', { status: 403 })
    const url = new URL(req.url)
    // Checked before routing, so a route added later is covered without a check of its own.
    if (needsToken(req.method, url.pathname) && !tokenMatches(req.headers.get(TOKEN_HEADER), state.token)) {
      return new Response('forbidden: this request needs the server token', { status: 403 })
    }

    if (req.method === 'GET' && url.pathname === '/') {
      const page = `<!doctype html>\n<meta name="${TOKEN_META}" content="${state.token}">\n<title>werk</title>\n<p>werk serves ${escapeHtml(ctx.folder)}</p>\n`
      return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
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
      return json(ok(await (handlers[name] as (ctx: OpContext, request: unknown) => Promise<unknown>)(ctx, request)))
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
  const state: CoreState = {
    root: options.root,
    store: createFileStore(mapPaths(options.root).log),
    subscribers: new Set(),
    queue(job) {
      const run = tail.then(job, job)
      tail = run.catch(() => undefined)
      return run
    },
    token: randomBytes(24).toString('hex'),
    touch() {
      if (!options.idleExitMs) return
      clearTimeout(idleTimer)
      idleTimer = setTimeout(() => {
        if (state.subscribers.size > 0) return state.touch()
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
    releaseLock(options.root, process.pid)
    throw new Error(`cannot listen on a port of this machine: ${(lastError as Error)?.message ?? 'no port to try'}`)
  }
  const listening = server
  const port = listening.port as number
  setLockPort(options.root, process.pid, port)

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
