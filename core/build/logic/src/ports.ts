import type { PortRange } from './env.ts'

export interface PortPool {
  /** The first and last port that the pool hands out. */
  first: number
  last: number
  /** How many ports each tree gets. */
  size: number
}

/** The ranges that a pool holds, in order. A range that would pass the pool's end is left out. */
export function poolRanges(pool: PortPool): PortRange[] {
  if (!Number.isInteger(pool.first) || !Number.isInteger(pool.last) || !Number.isInteger(pool.size) || pool.size < 1 || pool.last < pool.first)
    return []
  const ranges: PortRange[] = []
  for (let first = pool.first; first + pool.size - 1 <= pool.last; first += pool.size) ranges.push({ first, last: first + pool.size - 1 })
  return ranges
}

/** The first range of the pool whose first port no live tree holds, or undefined when every range is held (#build-tree-ports). */
export function freeRange(pool: PortPool, held: ReadonlySet<number>): PortRange | undefined {
  return poolRanges(pool).find((range) => !held.has(range.first))
}
