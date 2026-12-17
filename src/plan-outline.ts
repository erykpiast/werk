/**
 * The ticket outline: the list of tickets the outline writer fixes before any body is written,
 * and what the program makes of it. See #plan-tickets-outline.
 *
 * The outline holds every header line of every ticket. The program, not a body writer, puts
 * those lines on each ticket file, so a body writer cannot change an order, a citation or a
 * module name. Pure: it reads and writes text.
 */
import { extractJson } from './grade-parse.ts'

export type OutlineEntry = {
  num: number
  title: string
  cites: string[]
  blockedBy: number[]
  stories: number[]
  touches: string[]
  /** One sentence: what the ticket delivers. Neighbouring body writers read it. */
  delivers: string
}

/** The JSON shape the outline writer is told to write, one object per ticket. */
export const OUTLINE_FORMAT = `[{"num": 1, "title": "<one line>", "cites": ["<card id>"], "blocked_by": [<ticket numbers>], "stories": [<story numbers>], "touches": ["<module name>"], "delivers": "<one sentence: what this ticket makes work>"}]`

/** #plan-tickets-outline: tickets per body writer. */
export const BATCH_SIZE = 6

const nn = (num: number) => String(num).padStart(2, '0')
const strings = (v: unknown): string[] =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === 'string')
        .map((x) => x.trim().replace(/^#/, ''))
        .filter(Boolean)
    : []
const numbers = (v: unknown): number[] => (Array.isArray(v) ? v.map(Number).filter(Number.isInteger) : [])

/** The outline as written, or why it is unusable. Entries come back in number order. */
export function parseOutline(text: string): OutlineEntry[] | string {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (e) {
    return `the outline is not valid JSON: ${(e as Error).message}`
  }
  if (!Array.isArray(raw)) return 'the outline is not a JSON array'
  const out: OutlineEntry[] = []
  for (const [i, r] of raw.entries()) {
    const num = Number(r?.num)
    if (!Number.isInteger(num) || num < 1) return `outline entry ${i + 1} has no ticket number`
    if (typeof r?.title !== 'string' || !r.title.trim()) return `outline entry ${nn(num)} has no title`
    out.push({
      num,
      title: r.title.trim(),
      cites: strings(r.cites),
      blockedBy: numbers(r.blocked_by),
      stories: numbers(r.stories),
      touches: strings(r.touches),
      delivers: typeof r.delivers === 'string' ? r.delivers.trim() : '',
    })
  }
  const seen = new Set<number>()
  for (const e of out) {
    if (seen.has(e.num)) return `the outline holds ticket ${nn(e.num)} twice`
    seen.add(e.num)
  }
  if (!out.length) return 'the outline holds no ticket'
  return out.sort((a, b) => a.num - b.num)
}

/** The five header lines of a ticket file, from its outline entry. */
export function outlineHeader(e: OutlineEntry): string {
  return [
    `title: ${e.title}`,
    `cites: ${e.cites.join(', ')}`,
    `blocked_by: ${e.blockedBy.map(nn).join(', ')}`,
    `stories: ${e.stories.join(', ')}`,
    `touches: ${e.touches.join(', ')}`,
  ].join('\n')
}

/** A ticket file made from the outline line alone, so the ticket checks can judge the outline
 *  before any body exists (#plan-ticket-set-checks). */
export function stubTicket(e: OutlineEntry): string {
  return `${outlineHeader(e)}\n\n## What to build\n\n${e.delivers}\n\n## Acceptance criteria\n\n- [ ] ${e.delivers}\n\n## Checks\n\n- \`make test\`\n`
}

/** The ticket file: the outline's header, then the body writer's sections. Anything a body
 *  writer put above its first section is dropped, header lines included. */
export function composeTicket(e: OutlineEntry, body: string): string {
  const lines = body.split('\n')
  const first = lines.findIndex((l) => l.startsWith('## '))
  const sections = first < 0 ? '' : lines.slice(first).join('\n').trim()
  return `${outlineHeader(e)}\n\n${sections}\n`
}

/** The outline as the body writers and the reviewer read it: one line per ticket. */
export function outlineText(entries: OutlineEntry[]): string {
  return entries
    .map(
      (e) =>
        `- ${nn(e.num)} ${e.title} — delivers: ${e.delivers || '(not said)'}; cites ${e.cites.join(', ') || '(none)'}; blocked_by ${e.blockedBy.map(nn).join(', ') || '(none)'}; touches ${e.touches.join(', ') || '(none)'}`,
    )
    .join('\n')
}

/** The outline in batches of `size` tickets, in outline order (#plan-tickets-outline). */
export function batches<T>(entries: T[], size = BATCH_SIZE): T[][] {
  const out: T[][] = []
  for (let i = 0; i < entries.length; i += size) out.push(entries.slice(i, i + size))
  return out
}

/** The card ids that a batch's tickets cite, each once, in first-cited order
 *  (#plan-tickets-body-input). */
export function batchCites(batch: OutlineEntry[]): string[] {
  return [...new Set(batch.flatMap((e) => e.cites))]
}

/** One conflict the ticket reviewer found (#plan-tickets-review). */
export type ReviewFinding = { tickets: number[]; finding: string }

/** The reviewer's answer: a JSON array of findings. Ticket numbers outside `known` are dropped,
 *  and a finding that names none is dropped with them. Why the answer is unusable, as text. */
export function parseReview(text: string, known: Set<number>): ReviewFinding[] | string {
  const raw = extractJson(text)
  if (!Array.isArray(raw)) return 'the reviewer gave no JSON array'
  return raw.flatMap((r) => {
    const tickets = numbers(r?.tickets).filter((n) => known.has(n))
    const finding = typeof r?.finding === 'string' ? r.finding.trim() : ''
    return tickets.length && finding ? [{ tickets, finding }] : []
  })
}

/** The tickets a fresh body writer rewrites, each with the findings that name it. Of the
 *  tickets one finding names, the one earliest in the outline stands and the others change to
 *  fit it; a finding that names one ticket rewrites that ticket (#plan-tickets-review). */
export function rewrites(findings: ReviewFinding[]): Map<number, string[]> {
  const out = new Map<number, string[]>()
  for (const f of findings) {
    const sorted = [...new Set(f.tickets)].sort((a, b) => a - b)
    const targets = sorted.length > 1 ? sorted.slice(1) : sorted
    for (const n of targets) out.set(n, [...(out.get(n) ?? []), f.finding])
  }
  return out
}
