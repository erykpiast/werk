/**
 * The connection to the model provider, as the pipeline reads it (#build-offline). The server
 * probes the provider on a timer and writes one status file. Every build process only reads it:
 * a model step waits while it says down, and a session that ended on a connection error is
 * offline when it says down.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { isStale, nextStatus, parseConnection, type Connection, type Sample } from './connection-text.ts'
import { paths } from './project.ts'

/** How often the server probes. */
export const PROBE_EVERY_MS = Number(process.env.WERK_CONNECTION_PROBE_MS) > 0 ? Number(process.env.WERK_CONNECTION_PROBE_MS) : 5_000
/** How long one probe may take before the provider counts as unreachable. */
const PROBE_TIMEOUT_MS = 5_000
/** A status older than this has no writer. Twelve probes in a row would have to be missed. */
export const STALE_MS = PROBE_EVERY_MS * 12

const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export function readConnection(path = paths.connection): Connection | undefined {
  try {
    return parseConnection(readFileSync(path, 'utf8'))
  } catch {
    return undefined
  }
}

/** The file changes in one step, so a reader never sees half a status. */
export function writeConnection(c: Connection, path = paths.connection): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(c))
  renameSync(tmp, path)
}

/** One probe of the provider. Any answer that is not a server error means the connection works:
 *  the root of the API answers 404 when all is well. A network error or a timeout means it does
 *  not. The provider's address is the one the agent itself uses. */
export async function probeProvider(
  url = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com',
  fetchImpl: typeof fetch = fetch,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<Sample> {
  try {
    const res = await fetchImpl(url, { method: 'HEAD', signal: AbortSignal.timeout(timeoutMs) })
    return res.status >= 500 ? { up: false, reason: `the provider answered ${res.status}` } : { up: true }
  } catch (e) {
    return { up: false, reason: e instanceof Error ? e.message : String(e) }
  }
}

/** The server's side: probe now and then on a timer, and write each result. */
export function watchConnection(o: { path?: string; everyMs?: number; probe?: () => Promise<Sample>; now?: () => Date } = {}) {
  const path = o.path ?? paths.connection
  const probe = o.probe ?? (() => probeProvider())
  const now = o.now ?? (() => new Date())
  let running = false
  const sample = async () => {
    if (running) return
    running = true
    try {
      const s = await probe()
      writeConnection(nextStatus(readConnection(path), s, now().toISOString()), path)
    } finally {
      running = false
    }
  }
  void sample()
  const timer = setInterval(() => void sample(), o.everyMs ?? PROBE_EVERY_MS)
  timer.unref()
  return { sample, stop: () => clearInterval(timer) }
}

/** What a build process asks about the connection. */
export type ConnectionPort = {
  /** Resolves when a model step may start: at once while the connection is up, or when it comes
   *  back. It has no time limit. False when `signal` ended the wait. */
  wait(signal?: AbortSignal): Promise<boolean>
  /** After a session ended at `since` on a connection error or on silence: why the connection
   *  was down, or undefined when it was not. */
  confirm(since: number, signal?: AbortSignal): Promise<string | undefined>
}

/** The port over the status file. A missing or stale file says nothing, and nothing says up, so
 *  a build with no server beside it never waits. */
export function fileConnection(
  o: {
    path?: string
    pollMs?: number
    confirmMs?: number
    now?: () => number
    sleep?: (ms: number) => Promise<void>
    staleMs?: number
  } = {},
): ConnectionPort {
  // Outside a project there is no status file, and so no status.
  const read = () => {
    try {
      return readConnection(o.path ?? paths.connection)
    } catch {
      return undefined
    }
  }
  const now = o.now ?? Date.now
  const sleep = o.sleep ?? sleepMs
  const pollMs = o.pollMs ?? 1_000
  const staleMs = o.staleMs ?? STALE_MS
  const down = (c: Connection | undefined) => (c && !c.up && !isStale(c, now(), staleMs) ? c : undefined)
  return {
    async wait(signal) {
      while (down(read())) {
        if (signal?.aborted) return false
        await sleep(pollMs)
      }
      return !signal?.aborted
    },
    async confirm(since, signal) {
      // The server may not have probed since the session ended. Wait for its next probe, which
      // is at most one interval and one timeout away.
      // WERK_CONNECTION_CONFIRM_MS shortens that wait, so a test with no server beside it is quick.
      const until =
        now() +
        (o.confirmMs ??
          (process.env.WERK_CONNECTION_CONFIRM_MS
            ? Number(process.env.WERK_CONNECTION_CONFIRM_MS)
            : PROBE_EVERY_MS + PROBE_TIMEOUT_MS + 1_000))
      for (;;) {
        const c = read()
        // No status, or one that no probe refreshes: no server is writing, so there is nothing to wait for.
        if (!c || isStale(c, now(), staleMs)) return undefined
        if (!c.up) return c.reason ?? 'the connection to the provider is down'
        if (Date.parse(c.checkedAt) >= since) return undefined
        if (signal?.aborted || now() >= until) return undefined
        await sleep(Math.min(pollMs, 250))
      }
    },
  }
}
