/** A status that no probe has refreshed for this long counts as no status (#build-offline-status). */
export const CONNECTION_STALE_MS = 60_000

/** The probe's answer, with the time (milliseconds since the epoch) that the server wrote it. */
export interface ConnectionStatus {
  state: 'up' | 'down'
  at: number
}

/** What a reader makes of the status: up, down, or none when no probe has refreshed it for a minute or it cannot be read. */
export type ConnectionState = 'up' | 'down' | 'none'

/** The state a status gives at a time: a status older than a minute is none, so a build with no server beside it never waits (#build-offline-status). */
export function connectionState(status: ConnectionStatus | undefined, now: number): ConnectionState {
  if (status === undefined) return 'none'
  const age = now - status.at
  if (age >= CONNECTION_STALE_MS || age < -CONNECTION_STALE_MS) return 'none'
  return status.state
}

/** Reads the text of a status file. Anything that is not a status reads as no status. */
export function parseConnectionStatus(text: string): ConnectionStatus | undefined {
  try {
    const value = JSON.parse(text) as Partial<ConnectionStatus> | null
    if (value && (value.state === 'up' || value.state === 'down') && typeof value.at === 'number' && Number.isFinite(value.at))
      return { state: value.state, at: value.at }
  } catch {}
  return undefined
}

/** The text of a status file. */
export const connectionStatusText = (status: ConnectionStatus): string => `${JSON.stringify(status)}\n`

/** What a session says when it ends on a lost connection, or on an outage or an overload of the provider. */
const CONNECTION_ERRORS = [
  /\bECONNRESET\b/,
  /\bECONNREFUSED\b/,
  /\bETIMEDOUT\b/,
  /\bENOTFOUND\b/,
  /\bEAI_AGAIN\b/,
  /\bEPIPE\b/,
  /connection error/i,
  /connection (?:was )?(?:lost|closed|reset|refused)/i,
  /fetch failed/i,
  /network (?:error|is unreachable)/i,
  /timed? ?out/i,
  /overloaded/i,
  /\b(?:API Error: )?(?:500|502|503|504|529)\b/,
  /service unavailable/i,
  /bad gateway/i,
]

/** Whether an error text is one that a lost connection or a provider outage or overload gives. The text alone never makes a pass offline: the status must say down too. */
export const showsConnectionError = (text: string): boolean => CONNECTION_ERRORS.some((pattern) => pattern.test(text))

/** How a model session ended, as far as the connection matters: on an error text, or silent. */
export interface SessionEnding {
  error?: string
  silent?: boolean
}

/** Whether a session ended offline: it ended on a connection error or went silent, while the status says down (#build-offline-class). */
export const endedOffline = (state: ConnectionState, ending: SessionEnding): boolean =>
  state === 'down' && (ending.silent === true || (ending.error !== undefined && showsConnectionError(ending.error)))
