/**
 * #map-review: a reviewer reads every card that a change marks as soon as the change lands.
 * An agent that makes a change reviews in its own turn. A person's accept of an amend has no
 * agent running, so `werk serve` starts one here.
 *
 * The pure half finds the cards that an accepted amend marked since the last check, and writes
 * the brief. The I/O half debounces log changes, runs one reviewer at a time, and leaves the
 * position where it was when a run fails, so the next log change retries.
 */
import { fold } from './fold.ts'
import { readEvents } from './log.ts'
import type { RunAgent } from './sysdiag-sync.ts'
import type { Event } from './types.ts'

export const REVIEWER = 'mark-reviewer'
export const REVIEWER_TOOLS = ['Read', 'Grep', 'Glob', 'Bash(werk show:*)', 'Bash(werk stale:*)', 'Bash(werk rederive:*)', 'Bash(werk propose:*)']

/** The stale cards that an amend accepted after `fromSeq` marked, in the order to review them. */
export function markedByAmend(events: Event[], fromSeq: number): string[] {
  const since = events.find((e) => e.seq === fromSeq)?.at ?? ''
  const graph = fold(events)
  return graph.rederiveOrder.filter((id) => graph.stale.has(id) && (graph.flagWhy.get(id) ?? []).some((t) => t.kind === 'stale' && t.reason === 'amended' && t.at > since))
}

export function reviewBrief(cards: string[]): string {
  return [
    'A person accepted an amend. These cards are now marked stale by it:',
    '',
    ...cards.map((id) => `- ${id}`),
    '',
    'Review each one as #map-review says. Nobody reads your report but the log. Do not address a person, do not ask a question.',
  ].join('\n')
}

// ---------- I/O ----------

const DEBOUNCE_MS = 1500

export function startMarkReview(opts: { logPath: string; runAgent: RunAgent; debounceMs?: number; onDone?: (cards: string[], ok: boolean) => void }) {
  const latestSeq = () => readEvents(opts.logPath).at(-1)?.seq ?? 0
  // A first start does not review history: the marks as they stand are the baseline.
  let seq = latestSeq()
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false
  let again = false

  async function run() {
    running = true
    try {
      const events = readEvents(opts.logPath)
      const top = events.at(-1)?.seq ?? 0
      const cards = markedByAmend(events, seq)
      if (cards.length === 0) {
        seq = top
        return
      }
      const res = await opts.runAgent(REVIEWER, reviewBrief(cards), REVIEWER_TOOLS)
      if (res.ok) seq = top
      opts.onDone?.(cards, res.ok)
    } finally {
      running = false
      if (again) {
        again = false
        poke()
      }
    }
  }

  function poke() {
    if (running) {
      again = true
      return
    }
    clearTimeout(timer)
    timer = setTimeout(run, opts.debounceMs ?? DEBOUNCE_MS)
  }

  return { poke, stop: () => clearTimeout(timer) }
}
