/**
 * #map-review: a reviewer reads every card that a change marks as soon as the change lands.
 * An agent that makes a change reviews in its own turn. A person's accept of an amend has no
 * agent running, so the accept starts one here.
 *
 * The pure half finds the cards that an accepted amend marked since a log position, and writes
 * the brief. The I/O half starts the reviewer detached, from the accept itself.
 */
import { spawn, type SpawnOptions } from 'node:child_process'
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fold } from './fold.ts'
import { agentEnv } from './instructions.ts'
import { readEvents } from './log.ts'
import type { Event } from './types.ts'
import { trackProcess } from './journal-process.ts'

export const REVIEWER = 'mark-reviewer' as const
export const REVIEWER_TOOLS = [
  'Read',
  'Grep',
  'Glob',
  'Bash(werk show:*)',
  'Bash(werk stale:*)',
  'Bash(werk rederive:*)',
  'Bash(werk propose:*)',
]

/** The stale cards that an amend accepted after `fromSeq` marked, in the order to review them. */
export function markedByAmend(events: Event[], fromSeq: number): string[] {
  const since = events.find((e) => e.seq === fromSeq)?.at ?? ''
  const graph = fold(events)
  return graph.rederiveOrder.filter(
    (id) => graph.stale.has(id) && (graph.flagWhy.get(id) ?? []).some((t) => t.kind === 'stale' && t.reason === 'amended' && t.at > since),
  )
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

export const REVIEW_LOG = 'mark-review.log'

type Spawn = (cmd: string, args: string[], opts: SpawnOptions) => { pid?: number; unref(): void; on(ev: 'error', fn: () => void): unknown }

/** #map-review-live: the record of a reviewer's start, beside the map's log. */
export const REVIEW_RECORD = 'mark-review.json'
export type ReviewRecord = { cards: string[]; pid: number; at: string }

export function readReviewRecord(werkDir: string): ReviewRecord | null {
  const path = join(werkDir, REVIEW_RECORD)
  if (!existsSync(path)) return null
  try {
    const r = JSON.parse(readFileSync(path, 'utf8')) as ReviewRecord
    return Array.isArray(r.cards) && typeof r.pid === 'number' ? r : null
  } catch {
    return null
  }
}

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** The cards under review: in the record's list, still stale, and the reviewer's process alive.
 *  `stale` reads the map, so it is asked only for a live reviewer. */
export function reviewingCards(
  record: ReviewRecord | null,
  stale: () => Set<string>,
  alive: (pid: number) => boolean = pidAlive,
): string[] {
  if (!record || !alive(record.pid)) return []
  const marked = stale()
  return record.cards.filter((id) => marked.has(id))
}

/**
 * #map-review-start: the accept itself starts the reviewer as a detached process and returns
 * at once, so a command-line accept with no server runs it too. Its output goes to a file
 * beside the log, which is outside version control. `fromSeq` is the log position before the
 * accept. Returns the cards the reviewer was given, none when the accept marked nothing.
 */
export function startReviewAfterAccept(opts: {
  logPath: string
  werkDir: string
  cwd: string
  fromSeq: number
  spawnFn?: Spawn
}): string[] {
  const cards = markedByAmend(readEvents(opts.logPath), opts.fromSeq)
  if (cards.length === 0) return []
  const out = openSync(join(opts.werkDir, REVIEW_LOG), 'a')
  // The prompt goes first: --allowedTools is variadic and swallows what follows it.
  // #prin-log: a stream, so the log file holds each tool call, not the answer alone.
  const format = ['--output-format', 'stream-json', '--verbose']
  const args = [
    '--print',
    reviewBrief(cards),
    '--agent',
    REVIEWER,
    '--no-session-persistence',
    ...format,
    '--allowedTools',
    ...REVIEWER_TOOLS,
  ]
  const proc = (opts.spawnFn ?? spawn)('claude', args, {
    cwd: opts.cwd,
    detached: true,
    stdio: ['ignore', out, out],
    env: agentEnv(REVIEWER),
  })
  proc.on('error', () => {})
  const output = join(opts.werkDir, REVIEW_LOG)
  trackProcess(proc, { what: REVIEWER, cmd: 'claude', args, cwd: opts.cwd, werk: opts.werkDir, more: { cards, output } })
  proc.unref()
  if (proc.pid !== undefined) {
    const record: ReviewRecord = { cards, pid: proc.pid, at: new Date().toISOString() }
    writeFileSync(join(opts.werkDir, REVIEW_RECORD), JSON.stringify(record))
  }
  closeSync(out)
  return cards
}
