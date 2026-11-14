/**
 * #build-tree-ports: each tree the run checks in gets a range of ports that no other live tree
 * holds, so tests that start servers in parallel trees never ask for the same port.
 *
 * A range is a lease: a folder per range under the machine's temp folder, made with one
 * mkdir, which only one process can win. The lease names its tree and the werk process that
 * took it. It ends by itself when the tree is gone or that process has died, so no code path
 * that removes a tree has to remember to give its range back.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** The first port of the first range. The ranges end below 49152, where the system picks the
 *  port of a server that asks for port 0, so a leased port never meets one of those. */
export const FIRST_PORT = 41_000
export const RANGE_SIZE = 100
export const RANGES = 80

export const PORT_FIRST_ENV = 'WERK_PORT_FIRST'
export const PORT_LAST_ENV = 'WERK_PORT_LAST'

/** How long a range folder with no lease in it counts as being taken by another process. */
const CLAIM_MS = 10_000

type Lease = { tree: string; pid: number }

/** The folder of the leases: one per machine, or the folder that WERK_PORT_LEASES names. */
export const PORT_LEASES_ENV = 'WERK_PORT_LEASES'
const leaseDir = () => process.env[PORT_LEASES_ENV] || join(tmpdir(), 'werk-ports')

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function real(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

function read(slot: string): Lease | undefined {
  try {
    return JSON.parse(readFileSync(join(slot, 'lease.json'), 'utf8')) as Lease
  } catch {
    return undefined
  }
}

const envOf = (n: number) => {
  const first = FIRST_PORT + n * RANGE_SIZE
  return { [PORT_FIRST_ENV]: String(first), [PORT_LAST_ENV]: String(first + RANGE_SIZE - 1) }
}

/** The port range of a tree, as the environment of its checks and agents. The same tree gets
 *  the same range for as long as it lives. Throws when every range is held. */
export function portsFor(tree: string, dir = leaseDir()): Record<string, string> {
  const key = real(tree)
  mkdirSync(dir, { recursive: true })
  for (const name of readdirSync(dir)) {
    const lease = read(join(dir, name))
    if (lease?.tree === key && alive(lease.pid) && existsSync(key)) return envOf(Number(name))
  }
  for (let n = 0; n < RANGES; n++) {
    const slot = join(dir, String(n))
    const lease = read(slot)
    // A lease whose tree is gone or whose process died has ended. A range folder with no lease
    // in it is being taken by another process, unless it has stayed empty for CLAIM_MS.
    if (existsSync(slot) && lease && existsSync(lease.tree) && alive(lease.pid)) continue
    if (existsSync(slot) && !lease && Date.now() - statSync(slot).mtimeMs < CLAIM_MS) continue
    if (existsSync(slot)) rmSync(slot, { recursive: true, force: true })
    try {
      mkdirSync(slot)
    } catch {
      continue
    }
    writeFileSync(join(slot, 'lease.json'), JSON.stringify({ tree: key, pid: process.pid } satisfies Lease))
    return envOf(n)
  }
  throw new Error(`every one of the ${RANGES} port ranges is held by a live tree`)
}

/** The range of a tree, or none when every range is held: a check still runs, as before. */
export function portsOrNone(tree: string): Record<string, string> {
  try {
    return portsFor(tree)
  } catch {
    return {}
  }
}
