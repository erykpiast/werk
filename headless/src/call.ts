import { type Envelope, operationPath, TOKEN_HEADER, TOKEN_META } from '@werk/wire'

/** The server's token, from the meta tag of the served page (#proj-serve-trust). */
export const pageToken = (): string => document.querySelector<HTMLMetaElement>(`meta[name="${TOKEN_META}"]`)?.content ?? ''

/** A call that the server did not take. Its message is the reason that the page shows, and its code is the one the server gave. */
export class CallError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message)
  }
}

/** One call of the core interface with the page's token. */
export async function call<R>(name: string, body: unknown): Promise<R> {
  let response: Response
  try {
    response = await fetch(operationPath(name), {
      method: 'POST',
      headers: { 'content-type': 'application/json', [TOKEN_HEADER]: pageToken() },
      body: JSON.stringify(body),
    })
  } catch {
    throw new CallError('server not reachable')
  }
  let envelope: Envelope<R>
  try {
    envelope = (await response.json()) as Envelope<R>
  } catch {
    throw new CallError(response.ok ? 'the server answered with no result' : `the server answered ${response.status}`)
  }
  if (!envelope.ok) throw new CallError(envelope.error, envelope.code)
  return envelope.result
}
