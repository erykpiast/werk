/**
 * #map-manager: the map manager's queue on disk. One file of lines beside the map's log; the
 * request verb appends a request, and the server appends a start and an end. Every line is
 * appended whole, so a reader never sees half a line. See map-requests.ts for the fold.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { journalEvent } from './journal.ts'
import { foldQueue, parseQueue, type QueuedRequest, type QueueLine } from './map-requests.ts'
import { paths } from './project.ts'

export const queuePath = () => join(paths.werk, 'map-requests.jsonl')

export function readQueue(path = queuePath()): QueuedRequest[] {
  return foldQueue(existsSync(path) ? parseQueue(readFileSync(path, 'utf8')) : [])
}

export function appendQueue(line: QueueLine, path = queuePath()): void {
  mkdirSync(dirname(path), { recursive: true })
  appendFileSync(path, JSON.stringify(line) + '\n')
  journalEvent('map-requests', { type: line.type, payload: line }, { werk: dirname(path) })
}
