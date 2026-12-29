/**
 * #map-manager: the queue of requests to the map manager. Requests wait in the order they
 * arrive, and the manager takes the next only after the one before it is done.
 * #map-manager-request: a request carries a short brief and a pointer to the conversation: its
 * name and the span of messages in its chat log where the decision settled.
 *
 * The queue is one file of lines in the store: a line for each request, a line when the
 * manager starts it, and a line when its turn ends. This module folds those lines and writes
 * the prompt the manager reads. Pure: lines in, a queue or a text out.
 */

export type MapRequest = {
  id: string
  at: string
  brief: string
  /** The conversation that sent the request, and the span of its chat log, by line position. */
  convo: string
  from?: number
  to?: number
  /** #chat-assistant-topics: the topic of the conversation that sent it. */
  topic?: string
}

export type QueueLine =
  | ({ type: 'request' } & MapRequest)
  | { type: 'started'; id: string; at: string }
  | { type: 'done'; id: string; at: string; outcome: 'reply' | 'exit' }

export type QueuedRequest = MapRequest & { state: 'waiting' | 'running' | 'done' }

/** Each request with its state, in arrival order. A start or an end of an unknown request
 *  is ignored. */
export function foldQueue(lines: QueueLine[]): QueuedRequest[] {
  const out = new Map<string, QueuedRequest>()
  for (const l of lines) {
    if (l.type === 'request') {
      if (!out.has(l.id)) {
        const { type: _, ...req } = l
        out.set(l.id, { ...req, state: 'waiting' })
      }
      continue
    }
    const r = out.get(l.id)
    if (!r) continue
    if (l.type === 'started' && r.state === 'waiting') r.state = 'running'
    if (l.type === 'done') r.state = 'done'
  }
  return [...out.values()]
}

/** The request the manager works on now, if one runs. */
export function runningRequest(q: QueuedRequest[]): QueuedRequest | undefined {
  return q.find((r) => r.state === 'running')
}

/** The next request to start: the oldest that waits, and none while one runs. */
export function nextRequest(q: QueuedRequest[]): QueuedRequest | undefined {
  if (runningRequest(q)) return undefined
  return q.find((r) => r.state === 'waiting')
}

/** The id of a new request: `r` and one more than the count of requests so far. */
export function nextRequestId(q: QueuedRequest[]): string {
  return `r${q.length + 1}`
}

/** The queue lines of a file's text. A line that is not JSON is skipped. */
export function parseQueue(text: string): QueueLine[] {
  const out: QueueLine[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      out.push(JSON.parse(line) as QueueLine)
    } catch {}
  }
  return out
}

/** The turn name of a request's turn in the manager's conversation (#chat-turns). */
export const requestTurn = (id: string) => `map-request-${id}`

/** The span of a request as a person reads it. */
export function spanText(r: Pick<MapRequest, 'from' | 'to'>): string {
  if (r.from === undefined && r.to === undefined) return 'all messages'
  if (r.from === undefined) return `messages up to ${r.to}`
  if (r.to === undefined) return `messages from ${r.from}`
  return `messages ${r.from} to ${r.to}`
}

/** The message the manager gets for one request. It names the brief, the conversation and
 *  the span, and the command that reads the span. The rules of the work are in its prompt. */
export function requestPrompt(r: MapRequest): string {
  const span = [r.from === undefined ? '' : ` --from ${r.from}`, r.to === undefined ? '' : ` --to ${r.to}`].join('')
  return [
    // No request number: the person reads this conversation too, and the number means nothing there.
    `Map request${r.topic ? ` (topic ${r.topic})` : ''} from the conversation "${r.convo}".`,
    '',
    `Brief: ${r.brief}`,
    '',
    `Pointer: ${spanText(r)} of that conversation's chat log. Read it with:`,
    `    werk recall ${r.convo}${span}`,
  ].join('\n')
}
