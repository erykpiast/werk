// #map-fold-replay: the fold is a runtime operation, and its kill criterion watches how long a
// full fold takes. Every read that folds the whole log goes through `foldLog`, which times the
// fold and appends one line to a local file beside the log. #ui-measure-fold draws the lines.
// Old lines become one summary for each hour (fold-compact.ts), so the file stays small.
//
// A fold over a prefix of the log (a past state, as the rederive metric and the diagram sync
// take) is not a read of the map, so it is not timed. A read that repeats on a timer takes
// `foldUnchanged`, so the file holds only folds that ran.

import {
  appendFileSync,
  closeSync,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'
import { compactFoldTimes, type FoldTime, parseFoldTime } from './fold-compact.ts'
import { fold } from './fold.ts'
import { readEvents } from './log.ts'
import { paths } from './project.ts'
import type { Graph } from './types.ts'

export type { FoldTime }

/** The file is compacted each time it grows past a multiple of this many bytes. */
export const COMPACT_STEP = 1_000_000

/** Read the whole log, fold it, and record how long the fold took. */
export function foldLog(via: string, path = paths.foldTimes): Graph {
  const events = readEvents()
  const t = performance.now()
  const g = fold(events)
  const ms = Math.round((performance.now() - t) * 100) / 100
  try {
    mkdirSync(dirname(path), { recursive: true })
    const line = JSON.stringify({ at: new Date().toISOString(), events: events.length, ms, via }) + '\n'
    appendFileSync(path, line)
    const size = statSync(path).size
    if (Math.floor(size / COMPACT_STEP) > Math.floor((size - Buffer.byteLength(line)) / COMPACT_STEP)) compactFoldFile(path)
  } catch {
    // A read never fails because its timing could not be written.
  }
  return g
}

const last = new Map<string, { stamp: string; graph: Graph }>()

/**
 * The fold for a read that repeats while nothing changes, such as a poll or a timer. While the
 * log keeps its size and time, the last fold comes back and nothing is recorded. The caller
 * must not change the graph.
 */
export function foldUnchanged(via: string, path = paths.foldTimes): Graph {
  const log = paths.log
  const st = statSync(log, { throwIfNoEntry: false })
  const stamp = `${st?.size}:${st?.mtimeMs}`
  const kept = last.get(log)
  if (kept?.stamp === stamp) return kept.graph
  const graph = foldLog(via, path)
  last.set(log, { stamp, graph })
  return graph
}

/**
 * Compact the file in place, through a new file and a rename. Other processes append to it at
 * any time: the lines they add to the old file after the read move to the new one. When another
 * process replaced the file in the meantime, this one leaves it alone.
 */
export function compactFoldFile(path: string, compact = compactFoldTimes): void {
  const fd = openSync(path, 'r')
  const tmp = `${path}.${process.pid}.tmp`
  try {
    const text = readFileSync(fd)
    const end = text.lastIndexOf('\n') + 1
    writeFileSync(tmp, compact(text.subarray(0, end).toString('utf8'), Date.now()))
    if (statSync(path).ino !== fstatSync(fd).ino) return
    renameSync(tmp, path)
    const tail = Buffer.alloc(fstatSync(fd).size - end)
    readSync(fd, tail, 0, tail.length, end)
    appendFileSync(path, tail)
  } finally {
    closeSync(fd)
    rmSync(tmp, { force: true })
  }
}

/** The fold times in a file's text, from `since` on. A line cut off mid-write is skipped. */
export function foldTimes(text: string, since = 0): FoldTime[] {
  const out: FoldTime[] = []
  for (const line of text.split('\n')) {
    const row = parseFoldTime(line)
    if (row && !(Date.parse(row.at) < since)) out.push(row)
  }
  return out
}
