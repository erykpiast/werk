import type { AddRequest, Card, EditRequest, LinkRequest, Link, MoveRequest, RetitleRequest, SetAside, UnlinkRequest } from '@werk/map'

/** Who a write says made it: a claim of the actor, and the session tag of the pipeline agent. The core's identity port reads them. */
export interface WhoCalls {
  actor?: string
  session?: string
}

/** The answer of a write: the lines to print. */
export interface WriteResult {
  lines: string[]
}

/** A link of a card as `show` prints it. A held link has a ghost at one end. */
export interface ShownLink extends Link {
  held: boolean
}

type Write<R> = { request: R & WhoCalls; response: WriteResult }

/** Every operation of the core interface: one HTTP call with a JSON body and a JSON answer. */
export interface Operations {
  'core.info': { request: Record<string, never>; response: { folder: string; root: string; pid: number } }
  'map.show': { request: { id: string }; response: { card: Card; links: ShownLink[]; warnings: SetAside[] } }
  'map.add': Write<AddRequest>
  'map.link': Write<LinkRequest>
  'map.unlink': Write<UnlinkRequest>
  'map.move': Write<MoveRequest>
  'map.retitle': Write<RetitleRequest>
  'map.edit': Write<EditRequest>
  'map.accept': Write<{ id: string }>
  'map.discard': Write<{ id: string }>
}

export type OperationName = keyof Operations
export type Request<K extends OperationName> = Operations[K]['request']
export type Response<K extends OperationName> = Operations[K]['response']

/** The answer of every call: the result, or an error with a short code that a client can switch on. */
export type Envelope<T> = { ok: true; result: T } | { ok: false; error: string; code: string }

/** The operations that only read. Every other operation changes state or starts an agent, so it needs the server's token. */
export const READ_ONLY_OPERATIONS: readonly OperationName[] = ['core.info', 'map.show']

/** The request header that carries the server's token, and the name of the meta tag that the served page holds it in. */
export const TOKEN_HEADER = 'x-werk-token'
export const TOKEN_META = 'werk-token'

/** Whether a request must carry the token: any request that is not a read, and an operation that is not known to be one. */
export function needsToken(method: string, path: string): boolean {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false
  const name = method === 'POST' ? operationOf(path) : undefined
  return !(name !== undefined && (READ_ONLY_OPERATIONS as readonly string[]).includes(name))
}

/** The token that a served page holds in its meta tag, or undefined when the page holds none. */
export function tokenFromPage(html: string): string | undefined {
  return new RegExp(`<meta name="${TOKEN_META}" content="([A-Za-z0-9]+)"`).exec(html)?.[1]
}

export const EVENTS_PATH = '/api/events'

export const operationPath = (name: string) => `/api/${name}`

/** The operation a path names, or undefined when the path is not an operation path. */
export function operationOf(path: string): string | undefined {
  if (!path.startsWith('/api/') || path === EVENTS_PATH) return undefined
  const name = path.slice('/api/'.length)
  return /^[a-z][a-z.-]*$/.test(name) ? name : undefined
}

export const ok = <T>(result: T): Envelope<T> => ({ ok: true, result })
export const fail = (error: string, code = 'failed'): Envelope<never> => ({ ok: false, error, code })

/** An error that an operation raises on purpose. Its message and code reach the client. */
export class OperationError extends Error {
  constructor(
    message: string,
    readonly code: string = 'failed',
  ) {
    super(message)
  }
}
