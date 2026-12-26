/**
 * #map-manager: the server feeds the map manager one request at a time, in arrival order. It
 * starts the next request only after the manager's turn for the one before it ends, so two
 * changes never run at once and each sees the other's result in the map.
 *
 * The queue is a file that the request verb appends to from any process, so the feed reads it
 * again on a short timer. A request that was running when the server stopped is sent again at
 * the next start: its turn ended with the old agent, and a lost request would lose a decision.
 */
import type { ConvoManager } from './convo-manager.ts'
import { appendQueue, queuePath, readQueue } from './map-queue.ts'
import { nextRequest, requestPrompt, requestTurn, runningRequest } from './map-requests.ts'

export const FEED_MS = 1000

export class MapManagerFeed {
  private convos: ConvoManager
  private path: string
  private pollMs: number
  private timer: ReturnType<typeof setInterval> | null = null
  /** The request this feed sent and whose turn has not ended. */
  private current: string | null = null

  constructor(convos: ConvoManager, opts: { pollMs?: number; path?: string } = {}) {
    this.convos = convos
    this.path = opts.path ?? queuePath()
    this.pollMs = opts.pollMs ?? FEED_MS
  }

  start() {
    if (this.timer) return
    this.timer = setInterval(() => this.tick(), this.pollMs)
    // The feed alone must never keep the process alive.
    this.timer.unref?.()
    this.tick()
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  /** Send the next request, if none is in flight. */
  tick() {
    if (this.current) return
    const queue = readQueue(this.path)
    // A request marked running that this feed did not send is one an earlier server run left
    // unfinished. It goes again, ahead of every waiting request.
    const stale = runningRequest(queue)
    const next = stale ?? nextRequest(queue)
    if (!next) return
    this.current = next.id
    if (!stale) appendQueue({ type: 'started', id: next.id, at: new Date().toISOString() }, this.path)
    const agent = this.convos.mapManager()
    const turn = requestTurn(next.id)
    const off = agent.onMessage((m) => {
      if (!m.done || m.turn !== turn) return
      off()
      const outcome = /^The agent exited/.test(m.text) ? 'exit' : 'reply'
      appendQueue({ type: 'done', id: next.id, at: new Date().toISOString(), outcome }, this.path)
      this.current = null
      this.tick()
    })
    agent.send(requestPrompt(next), undefined, [], turn)
  }
}
