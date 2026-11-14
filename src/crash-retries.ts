/**
 * The record of automatic crash retries, one line for each retry that finished
 * (#chat-crash-retry-success). It lives in the project's .werk folder beside the other
 * records. The share and the verdict are folded in retry-share.ts; this file only appends,
 * reads, and finds the kill criterion on #chat-crash-retry.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { foldLog } from './fold-time.ts'
import { paths } from './project.ts'
import { parseRetries, retryVerdict, type RetryRecord, type RetryVerdict } from './retry-share.ts'

export function appendRetry(record: RetryRecord, path = paths.crashRetries) {
  mkdirSync(dirname(path), { recursive: true })
  appendFileSync(path, JSON.stringify(record) + '\n')
}

/** Every recorded retry, oldest first. */
export function readRetries(path = paths.crashRetries): RetryRecord[] {
  return existsSync(path) ? parseRetries(readFileSync(path, 'utf8')) : []
}

/** The share, and the state of the metric kill criterion on #chat-crash-retry, now. Null when
 *  the map holds no such criterion. A kill-state check reads this; nothing here writes the map. */
export function crashRetryVerdict(now = Date.now(), path = paths.crashRetries): RetryVerdict | null {
  const criterion = foldLog('crash retry share')
    .nodes.get('chat-crash-retry')
    ?.kill?.find((c) => c.form === 'metric')
  return criterion ? retryVerdict(readRetries(path), criterion, now) : null
}
