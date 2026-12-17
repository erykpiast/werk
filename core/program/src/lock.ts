import { closeSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import { mapPaths } from './mapfolder.ts'

/** Who serves a map: a process, and the port once it listens. */
export interface CoreLock {
  pid: number
  port: number | null
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function readLock(root: string): CoreLock | undefined {
  try {
    const data = JSON.parse(readFileSync(mapPaths(root).lock, 'utf8')) as Partial<CoreLock>
    return typeof data.pid === 'number' ? { pid: data.pid, port: typeof data.port === 'number' ? data.port : null } : undefined
  } catch {
    return undefined
  }
}

export type Acquired = { ok: true } | { ok: false; holder: CoreLock }

/**
 * Takes the lock in one step that fails when the file exists. A lock of a dead process is removed and taken.
 * A lock that does not parse is stale when `unparsedIsStale` is set, and held otherwise.
 */
export function acquireLock(root: string, pid: number, unparsedIsStale = true): Acquired {
  const path = mapPaths(root).lock
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, 'wx')
      writeSync(fd, JSON.stringify({ pid, port: null }))
      closeSync(fd)
      return { ok: true }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const holder = readLock(root)
      if (holder ? isAlive(holder.pid) : !unparsedIsStale) return { ok: false, holder: holder ?? { pid: 0, port: null } }
      rmSync(path, { force: true })
    }
  }
  const holder = readLock(root)
  return { ok: false, holder: holder ?? { pid: 0, port: null } }
}

/** The wait of a start that finds a live holder: it covers a server that is still stopping. */
export const LOCK_WAIT_MS = 3000

/** Like `acquireLock`, but a live holder is waited for until `waitMs` has passed. After the wait an unparsed lock is stale. */
export async function acquireLockWaiting(root: string, pid: number, waitMs = LOCK_WAIT_MS, pollMs = 50): Promise<Acquired> {
  const deadline = Date.now() + waitMs
  for (;;) {
    const taken = acquireLock(root, pid, false)
    if (taken.ok) return taken
    if (Date.now() >= deadline) return acquireLock(root, pid, true)
    await Bun.sleep(pollMs)
  }
}

export function setLockPort(root: string, pid: number, port: number): void {
  writeFileSync(mapPaths(root).lock, JSON.stringify({ pid, port }))
}

/** Removes the lock when this process holds it. */
export function releaseLock(root: string, pid: number): void {
  if (readLock(root)?.pid === pid) rmSync(mapPaths(root).lock, { force: true })
}
