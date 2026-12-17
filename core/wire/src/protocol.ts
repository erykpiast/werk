import type { Card } from '@werk/map'

/** Every operation of the core interface: one HTTP call with a JSON body and a JSON answer. */
export interface Operations {
  'core.info': { request: Record<string, never>; response: { folder: string; root: string; pid: number } }
  'map.show': { request: { id: string }; response: { card: Card } }
}

export type OperationName = keyof Operations
export type Request<K extends OperationName> = Operations[K]['request']
export type Response<K extends OperationName> = Operations[K]['response']

/** The answer of every call: the result, or an error with a short code that a client can switch on. */
export type Envelope<T> = { ok: true; result: T } | { ok: false; error: string; code: string }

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
