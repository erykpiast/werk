import type { ChatUpdate } from '@werk/chat'
import {
  type Envelope,
  EVENTS_PATH,
  type OperationName,
  operationPath,
  parseFrames,
  READ_ONLY_OPERATIONS,
  type Request,
  type Response,
  TOKEN_HEADER,
  tokenFromPage,
} from '@werk/wire'

/** A failed call: the core refused it or could not be reached. */
export class WireError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message)
  }
}

/** The token of the server at an address, read from its page the way the page's own script reads it. */
export async function fetchToken(baseUrl: string): Promise<string> {
  const token = tokenFromPage(await (await fetch(`${baseUrl}/`)).text())
  if (!token) throw new WireError(`the core at ${baseUrl} served no token`, 'no-token')
  return token
}

/** One typed call to the core. A call that changes state carries the server's token. */
export async function call<K extends OperationName>(baseUrl: string, name: K, request: Request<K>): Promise<Response<K>> {
  let envelope: Envelope<Response<K>>
  try {
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (!READ_ONLY_OPERATIONS.includes(name)) headers[TOKEN_HEADER] = await fetchToken(baseUrl)
    const response = await fetch(`${baseUrl}${operationPath(name)}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(request),
    })
    envelope = (await response.json()) as Envelope<Response<K>>
  } catch (error) {
    throw new WireError(`cannot reach the core at ${baseUrl}: ${(error as Error).message}`, 'unreachable')
  }
  if (!envelope.ok) throw new WireError(envelope.error, envelope.code)
  return envelope.result
}

export interface StreamedEvent {
  /** The position after this event. Pass it as `from` to resume. */
  position: number
  event: unknown
}

/** One item of the event stream: a log event with its position, a live update of the chat, or the bare signal that the pipeline log grew. */
export type StreamItem = ({ kind: 'log' } & StreamedEvent) | { kind: 'chat'; update: ChatUpdate } | { kind: 'pipeline' }

/** The whole event stream of the core, from a position. The stream ends when the connection closes or the signal aborts. */
export async function* streamItems(baseUrl: string, from = 0, signal?: AbortSignal): AsyncGenerator<StreamItem> {
  const response = await fetch(`${baseUrl}${EVENTS_PATH}?from=${from}`, { signal, headers: { accept: 'text/event-stream' } })
  if (!response.ok || !response.body) throw new WireError(`the event stream answered ${response.status}`, 'stream')
  const decoder = new TextDecoder()
  let pending = ''
  for await (const bytes of response.body) {
    const parsed = parseFrames(pending, decoder.decode(bytes, { stream: true }))
    pending = parsed.rest
    for (const frame of parsed.frames) {
      if (frame.id !== null) yield { kind: 'log', position: frame.id, event: JSON.parse(frame.data) }
      else if (frame.event === 'chat') yield { kind: 'chat', update: JSON.parse(frame.data) as ChatUpdate }
      else if (frame.event === 'pipeline') yield { kind: 'pipeline' }
    }
  }
}

/** The log events of the core's stream, from a position. */
export async function* streamEvents(baseUrl: string, from = 0, signal?: AbortSignal): AsyncGenerator<StreamedEvent> {
  for await (const item of streamItems(baseUrl, from, signal)) if (item.kind === 'log') yield { position: item.position, event: item.event }
}
