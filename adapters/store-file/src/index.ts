import { closeSync, existsSync, fstatSync, ftruncateSync, mkdirSync, openSync, readFileSync, readSync, writeSync } from 'node:fs'
import { dirname } from 'node:path'
import type { LogStore, ReadResult, StoredEvent } from '@werk/store-port'

/** Where the last complete line ends. A crash in the middle of a write leaves a tail with no newline. */
function completeLength(buf: Buffer): number {
  return buf.lastIndexOf(0x0a) + 1
}

function readLines(path: string): string[] {
  if (!existsSync(path)) return []
  const buf = readFileSync(path)
  return buf
    .subarray(0, completeLength(buf))
    .toString('utf8')
    .split('\n')
    .filter((line) => line !== '')
}

/** A log store over one JSON-lines file. One line is one event. */
export function createFileStore(path: string): LogStore {
  const read = async (from = 0): Promise<ReadResult> => {
    const lines = readLines(path)
    return { events: lines.slice(from).map((line) => JSON.parse(line) as StoredEvent), next: lines.length }
  }

  const append = async (events: StoredEvent[]): Promise<number> => {
    // Serialize everything before the file is touched, so a bad event writes nothing.
    const text = events.map((event) => `${JSON.stringify(event)}\n`).join('')
    if (!text) return (await read()).next
    mkdirSync(dirname(path), { recursive: true })
    const fd = openSync(path, 'a+')
    try {
      // Cut off a torn tail from a crashed write, so the new lines start clean.
      const size = fstatSync(fd).size
      const head = Buffer.alloc(size)
      readSync(fd, head, 0, size, 0)
      if (completeLength(head) < size) ftruncateSync(fd, completeLength(head))
      writeSync(fd, text)
    } finally {
      closeSync(fd)
    }
    return (await read()).next
  }

  return { append, read }
}
