import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { freeRange, type PortPool, type PortRange, poolRanges } from '@werk/build'
import { isAlive } from '../lock.ts'
import { wholeNumber } from '../net.ts'

/** Where the machine's live ranges are recorded when no setting names a folder. One folder serves every run on the machine. */
export const DEFAULT_PORTS_DIR = join(tmpdir(), 'werk-tree-ports')
/** The pool of tree ranges when no setting gives one: twenty ranges of one hundred ports. */
export const DEFAULT_POOL: PortPool = { first: 42000, last: 43999, size: 100 }

/** The pool and the folder of the records, read from the settings of the process (WERK_TREE_PORT_FIRST, _LAST and _SIZE, and WERK_TREE_PORTS_DIR). */
export function portSettings(env: Record<string, string | undefined>): { pool: PortPool; dir: string } {
  return {
    pool: {
      first: wholeNumber(env.WERK_TREE_PORT_FIRST) ?? DEFAULT_POOL.first,
      last: wholeNumber(env.WERK_TREE_PORT_LAST) ?? DEFAULT_POOL.last,
      size: wholeNumber(env.WERK_TREE_PORT_SIZE) ?? DEFAULT_POOL.size,
    },
    dir: env.WERK_TREE_PORTS_DIR || DEFAULT_PORTS_DIR,
  }
}

/** A range a live tree holds. It is free again when `release` runs, or when the process that holds it is gone. */
export interface HeldRange extends PortRange {
  release(): void
}

export interface PortRegistry {
  /** Gives a tree a range that no other live tree on the machine holds (#build-tree-ports). Throws when every range of the pool is held. */
  claim(tree: string): HeldRange
}

interface Record_ {
  pid: number
  tree: string
}

/**
 * One record file for each held range, named by the range's first port and made in one step that fails when it exists, so two processes never
 * hold one range. The record of a process that is gone is removed and the range is taken again.
 */
export function createPortRegistry(dir: string, pool: PortPool, pid = process.pid): PortRegistry {
  const file = (first: number) => join(dir, String(first))
  const read = (first: number): Record_ | undefined => {
    try {
      const data = JSON.parse(readFileSync(file(first), 'utf8')) as Partial<Record_>
      return typeof data.pid === 'number' ? { pid: data.pid, tree: String(data.tree ?? '') } : undefined
    } catch {
      return undefined
    }
  }
  /** The first ports of the ranges whose holder is alive. A record that cannot be read is held: its writer may be between two steps. */
  const held = (): Set<number> => {
    mkdirSync(dir, { recursive: true })
    const live = new Set<number>()
    for (const name of readdirSync(dir)) {
      const first = wholeNumber(name)
      if (first === undefined) continue
      const record = read(first)
      if (record === undefined || isAlive(record.pid)) live.add(first)
      else rmSync(file(first), { force: true })
    }
    return live
  }
  return {
    claim(tree) {
      for (let attempt = 0; attempt < poolRanges(pool).length + 1; attempt++) {
        const range = freeRange(pool, held())
        if (!range)
          throw new Error(`every range of ports is held by a live tree (${pool.first} to ${pool.last}): the ports of ${tree} cannot be given`)
        try {
          writeFileSync(file(range.first), JSON.stringify({ pid, tree } satisfies Record_), { flag: 'wx' })
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
          throw error
        }
        return { ...range, release: () => rmSync(file(range.first), { force: true }) }
      }
      throw new Error(`no range of ports could be taken for ${tree}`)
    },
  }
}
