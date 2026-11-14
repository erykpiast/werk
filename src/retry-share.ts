/**
 * The share of automatic crash retries that end in a reply (#chat-crash-retry-success).
 * Pure: it folds the lines of the retry record, and judges the share against a kill
 * criterion. Reading and writing the record is crash-retries.ts.
 */

/** One finished retry. `at` is when the retry started. A retry that still runs has no record. */
export type RetryRecord = { convo: string; at: string; outcome: 'reply' | 'failure' }

/** Every record in the text of the file. A line that does not parse, or that lacks a
 *  conversation, a time or a known outcome, is skipped: a half-written line is not fatal. */
export function parseRetries(text: string): RetryRecord[] {
  const out: RetryRecord[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const r = JSON.parse(line)
      if (typeof r?.convo === 'string' && typeof r.at === 'string' && (r.outcome === 'reply' || r.outcome === 'failure')) {
        out.push({ convo: r.convo, at: r.at, outcome: r.outcome })
      }
    } catch {
      /* a half-written line */
    }
  }
  return out
}

export type RetryShare = { reply: number; finished: number; share: number | null }

/**
 * Retries that ended in a reply over all finished retries, over every conversation. With
 * `since` (a time in ms), only retries that started at or after it count. The share is null
 * when no retry finished: there is nothing to divide.
 */
export function retryShare(records: RetryRecord[], since = -Infinity): RetryShare {
  const inWindow = records.filter((r) => Date.parse(r.at) >= since)
  const reply = inWindow.filter((r) => r.outcome === 'reply').length
  const finished = inWindow.length
  return { reply, finished, share: finished ? reply / finished : null }
}

/** "< 20%" as the share 0.2. Null when the text is not a share below a percentage. */
export function thresholdOf(text: string | undefined): number | null {
  const m = /^\s*<\s*(\d+(?:\.\d+)?)\s*%\s*$/.exec(text ?? '')
  return m ? Number(m[1]) / 100 : null
}

const DAY_MS = 86_400_000

/** "30d" as milliseconds. Null when the text is not a whole number of days. */
export function windowOf(text: string | undefined): number | null {
  const m = /^\s*(\d+)\s*d\s*$/.exec(text ?? '')
  return m ? Number(m[1]) * DAY_MS : null
}

export type RetryCriterion = { threshold?: string; window?: string; minSample?: number }

export type RetryVerdict = RetryShare & { state: 'monitored' | 'unmonitored' | 'fired' }

/**
 * What a kill-state check reads. The threshold, window and minimum sample are those of the
 * kill criterion on #chat-crash-retry. Under the minimum sample the criterion cannot fire, so it
 * stays `monitored`. A criterion whose threshold or window cannot be read is `unmonitored`:
 * the share is still returned, and no state is claimed.
 */
export function retryVerdict(records: RetryRecord[], criterion: RetryCriterion, now: number): RetryVerdict {
  const threshold = thresholdOf(criterion.threshold)
  const window = windowOf(criterion.window)
  const counted = retryShare(records, window === null ? -Infinity : now - window)
  if (threshold === null || window === null) return { ...counted, state: 'unmonitored' }
  const enough = counted.finished >= (criterion.minSample ?? 1)
  return { ...counted, state: enough && counted.share! < threshold ? 'fired' : 'monitored' }
}
