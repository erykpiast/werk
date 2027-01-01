/**
 * The journal's line for a request to the server (#prin-log): every request that asks for a
 * change, and every request that fails. A read that works leaves none.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { journal, type JournalOptions } from './journal.ts'

/** What the routes add to a request, for its line: the body they read, and its project. */
export type Recorded = IncomingMessage & { werkBody?: string; werkProject?: string }

export function recordRequest(req: Recorded, res: ServerResponse, o: () => JournalOptions = () => ({})): void {
  const since = Date.now()
  let answer: string | undefined
  const end = res.end.bind(res) as (...args: unknown[]) => ServerResponse
  // The answer of a failed request says why it failed.
  res.end = ((...args: unknown[]) => {
    if (res.statusCode >= 400 && typeof args[0] === 'string') answer = args[0]
    return end(...args)
  }) as ServerResponse['end']
  res.once('close', () => {
    if ((req.method === 'GET' || req.method === 'HEAD') && res.statusCode < 400) return
    const fields = {
      method: req.method,
      path: req.url,
      status: res.statusCode,
      ms: Date.now() - since,
      body: req.werkBody,
      answer,
      // The client went away before the answer was written.
      aborted: res.writableFinished ? undefined : true,
    }
    journal('request', fields, o())
  })
}
