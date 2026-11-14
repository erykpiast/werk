/**
 * The pure half of the connection to the model provider: which error texts say the connection
 * broke, and how one probe sample changes the status. The files and the network are in
 * connection.ts. See #build-offline.
 */

/** The one status of the connection. `since` is when `up` last changed; `checkedAt` is the
 *  time of the last probe, so a reader can tell a live writer from a dead one. */
export type Connection = { up: boolean; since: string; checkedAt: string; reason?: string }

/** What one probe saw. */
export type Sample = { up: boolean; reason?: string }

/** Error text of a lost connection, or of a provider that cannot take the request: a socket
 *  error, a name that does not resolve, an outage or an overload. A session that ends on one of
 *  these says nothing about the ticket's code. */
const CONNECTION_PATTERNS: RegExp[] = [
  /\bECONN(?:RESET|REFUSED|ABORTED)\b/,
  /\bENOTFOUND\b|\bEAI_AGAIN\b/,
  /\bETIMEDOUT\b|\bENETUNREACH\b|\bENETDOWN\b|\bEHOSTUNREACH\b/,
  /\bsocket hang up\b/i,
  /\bunable to connect\b/i,
  /\bfetch failed\b/i,
  /\bconnection (?:error|refused|reset|closed|lost|timed out)\b/i,
  /\bnetwork (?:error|is unreachable)\b/i,
  /\boverloaded(?:_error)?\b/i,
  /\bapi error:?\s*5\d\d\b/i,
  /\bservice unavailable\b|\bbad gateway\b|\bgateway time-?out\b/i,
]

export function isConnectionError(text: string | undefined): boolean {
  return !!text && CONNECTION_PATTERNS.some((p) => p.test(text))
}

/** The status after one probe. `since` moves only when `up` flips, so it says how long the
 *  connection has been in its present state. */
export function nextStatus(prev: Connection | undefined, sample: Sample, now: string): Connection {
  const since = prev && prev.up === sample.up ? prev.since : now
  return { up: sample.up, since, checkedAt: now, ...(!sample.up && sample.reason ? { reason: sample.reason } : {}) }
}

/** A status that no probe has refreshed for `maxAgeMs`: its writer is gone, so it says nothing. */
export function isStale(c: Connection, nowMs: number, maxAgeMs: number): boolean {
  const at = Date.parse(c.checkedAt)
  return !Number.isFinite(at) || nowMs - at > maxAgeMs
}

/** Read a status from file text. Anything that is not a status gives undefined. */
export function parseConnection(text: string): Connection | undefined {
  try {
    const c = JSON.parse(text) as Partial<Connection>
    if (typeof c?.up !== 'boolean' || typeof c.since !== 'string' || typeof c.checkedAt !== 'string') return undefined
    return { up: c.up, since: c.since, checkedAt: c.checkedAt, ...(typeof c.reason === 'string' ? { reason: c.reason } : {}) }
  } catch {
    return undefined
  }
}
