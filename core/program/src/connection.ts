import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { type ConnectionState, connectionState, connectionStatusText, parseConnectionStatus } from '@werk/build'
import { mapPaths } from './mapfolder.ts'

/** The connection status of a project as it reads now: no file, an unreadable file and a file no probe refreshed for a minute all read as none (#build-offline-status). */
export function readConnection(root: string, now: number = Date.now()): ConnectionState {
  try {
    return connectionState(parseConnectionStatus(readFileSync(mapPaths(root).connection, 'utf8')), now)
  } catch {
    return 'none'
  }
}

/** Writes the status. The file is replaced whole, so a reader never sees half a status. */
export function writeConnection(root: string, state: 'up' | 'down', now: number = Date.now()): void {
  const file = mapPaths(root).connection
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, connectionStatusText({ state, at: now }))
  renameSync(temp, file)
}

export interface ProbeOptions {
  /** The address of the model provider. Any answer from it means up; no answer in the time means down. */
  url: string
  intervalMs: number
  timeoutMs?: number
  /** Replaces the network call. A test names it; the server uses the real one. */
  fetch?: (url: string, init: { signal: AbortSignal }) => Promise<unknown>
}

/** The provider the probe reaches when no setting names another. */
export const DEFAULT_PROBE_URL = 'https://api.anthropic.com'
export const DEFAULT_PROBE_INTERVAL_MS = 10_000

/** The probe's options from the environment: the setting `WERK_PROBE_URL` names the address, and `off` turns the probe off. */
export function probeOptions(env: Record<string, string | undefined>): ProbeOptions | undefined {
  const url = env.WERK_PROBE_URL?.trim() || DEFAULT_PROBE_URL
  if (url === 'off') return undefined
  const interval = Number(env.WERK_PROBE_INTERVAL_MS)
  return { url, intervalMs: Number.isInteger(interval) && interval > 0 ? interval : DEFAULT_PROBE_INTERVAL_MS }
}

/** Probes the provider at the interval and writes up or down after each probe, the first one at once. Returns the stop. This is the one writer of the status (#build-offline-status). */
export function startProbe(root: string, options: ProbeOptions): { stop(): void; first: Promise<void> } {
  const call = options.fetch ?? ((url: string, init: { signal: AbortSignal }) => fetch(url, { method: 'HEAD', signal: init.signal }))
  let stopped = false
  let busy = false
  const probe = async () => {
    if (busy || stopped) return
    busy = true
    let state: 'up' | 'down' = 'up'
    try {
      await call(options.url, { signal: AbortSignal.timeout(options.timeoutMs ?? 5000) })
    } catch {
      state = 'down'
    }
    busy = false
    if (!stopped) writeConnection(root, state)
  }
  const first = probe()
  const timer = setInterval(() => void probe(), options.intervalMs)
  timer.unref()
  return {
    first,
    stop() {
      stopped = true
      clearInterval(timer)
    },
  }
}

/** Resolves when the status does not say down, or when the signal aborts. The wait has no time limit (#build-offline-no-limit). */
export async function waitUntilUp(read: () => ConnectionState, signal: AbortSignal, pollMs = 500): Promise<void> {
  while (read() === 'down' && !signal.aborted) await Bun.sleep(pollMs)
}
