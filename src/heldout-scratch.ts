/**
 * A held-out step's shell command, with a temp folder of its own that the run watches
 * (#val-heldout-base-env). A kept test that copies from a wrong path can fill the disk: one copy
 * from an empty base path copied the whole root filesystem into `mktemp -d`. The step's `TMPDIR`
 * points into a fresh folder, the run measures that folder while the step runs, and stops the
 * step when it holds more than the limit. The folder goes when the step ends, after the processes
 * still in it are killed (#build-folder-reap).
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runCheck } from './loop.ts'
import type { CheckResult } from './loop-prompt.ts'
import { reap } from './reap.ts'

/** The most a held-out step may write into its own temp folder. */
export const STEP_TMP_LIMIT_BYTES = 5 * 1024 ** 3
/** How often the run measures a step's temp folder. */
export const STEP_TMP_POLL_MS = 5000

/** `overLimit`: set when the run stopped the step because its temp folder passed the limit. */
export type WatchedResult = CheckResult & { overLimit?: string }

/** The bytes the files under `dir` take on disk, by `du`. A file that goes away during the count
 *  makes `du` exit non-zero, but its total still holds. */
function diskUse(dir: string): Promise<number> {
  return new Promise((resolve) => {
    const proc = spawn('du', ['-sk', dir], { stdio: ['ignore', 'pipe', 'ignore'] })
    let out = ''
    proc.stdout.on('data', (d) => (out += d))
    proc.on('error', () => resolve(0))
    proc.on('close', () => resolve((Number.parseInt(out.trim().split('\n').at(-1) ?? '', 10) || 0) * 1024))
  })
}

/** A short root: a browser puts its socket under `TMPDIR`, and a socket path has a length limit. */
const scratchRoot = () => (existsSync('/tmp') ? '/tmp' : tmpdir())

export async function runWatched(
  cwd: string,
  cmd: string,
  o: { signal?: AbortSignal; env?: Record<string, string>; limitBytes?: number; pollMs?: number },
): Promise<WatchedResult> {
  const limit = o.limitBytes ?? STEP_TMP_LIMIT_BYTES
  const scratch = mkdtempSync(join(scratchRoot(), 'wh-'))
  const stop = new AbortController()
  const signal = o.signal ? AbortSignal.any([o.signal, stop.signal]) : stop.signal
  let overLimit: string | undefined
  let busy = false
  const timer = setInterval(async () => {
    if (busy || overLimit) return
    busy = true
    const bytes = await diskUse(scratch)
    busy = false
    if (bytes > limit && !overLimit) {
      overLimit = `the step wrote ${bytes} bytes into its temp folder, more than the limit of ${limit} bytes, and was stopped`
      stop.abort()
    }
  }, o.pollMs ?? STEP_TMP_POLL_MS)
  try {
    const r = await runCheck(cwd, cmd, undefined, signal, { ...o.env, TMPDIR: scratch, TMP: scratch, TEMP: scratch })
    return overLimit ? { ...r, overLimit } : r
  } finally {
    clearInterval(timer)
    // #build-folder-reap: only this step uses the folder, so what still runs in it is the step's.
    reap([scratch])
    rmSync(scratch, { recursive: true, force: true })
  }
}
