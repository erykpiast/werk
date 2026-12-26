/**
 * The ticket outline: the list of tickets the outline writer fixes before any body is written,
 * and what the program makes of it. See #plan-tickets-outline.
 *
 * The outline holds every header line of every ticket. The program, not a body writer, puts
 * those lines on each ticket file, so a body writer cannot change an order, a citation or a
 * module name. Pure: it reads and writes text.
 */
import { extractJson } from './grade-parse.ts'
import { planShape, shapeProblems } from './plan-shape.ts'
import type { ShapeTicket } from './plan-shape.ts'

export type OutlineEntry = {
  num: number
  title: string
  cites: string[]
  blockedBy: number[]
  /** The soft order the program wrote from the review (#plan-tickets-review-order). No outline
   *  writer gives it. */
  after?: number[]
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

/** The header lines of a ticket file, from its outline entry: five, and `after:` when the entry
 *  has a soft order. */
export function outlineHeader(e: OutlineEntry): string {
  return [
    `title: ${e.title}`,
    `cites: ${e.cites.join(', ')}`,
    `blocked_by: ${e.blockedBy.map(nn).join(', ')}`,
    ...(e.after?.length ? [`after: ${e.after.map(nn).join(', ')}`] : []),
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

/** A missing order edge the reviewer found: `ticket` uses what `needs` builds, with no
 *  blocked_by on it (#plan-tickets-review-order). */
export type OrderEdge = { ticket: number; needs: number; finding: string }

export type ReviewAnswer = { conflicts: ReviewFinding[]; order: OrderEdge[] }

/** The reviewer's answer: a JSON array of conflicts and order edges. An object with a `needs`
 *  key is an order edge, read strictly: two different ticket numbers the outline holds and a
 *  finding, or it is dropped. In a conflict, ticket numbers outside `known` are dropped, and a
 *  conflict that names none is dropped with them. Why the answer is unusable, as text. */
export function parseReview(text: string, known: Set<number>): ReviewAnswer | string {
  const raw = extractJson(text)
  if (!Array.isArray(raw)) return 'the reviewer gave no JSON array'
  const conflicts: ReviewFinding[] = []
  const order: OrderEdge[] = []
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue
    const finding = typeof r.finding === 'string' ? r.finding.trim() : ''
    if ('needs' in r) {
      const ok = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && known.has(n)
      if (ok(r.ticket) && ok(r.needs) && r.ticket !== r.needs && finding && !('tickets' in r))
        order.push({ ticket: r.ticket, needs: r.needs, finding })
      continue
    }
    const tickets = numbers(r.tickets).filter((n) => known.has(n))
    if (tickets.length && finding) conflicts.push({ tickets, finding })
  }
  return { conflicts, order }
}

/** For each ticket that `rewrites` sends to a writer, the other tickets its findings name: what
 *  the second read sets it beside (#plan-tickets-review). */
export function rewritePartners(findings: ReviewFinding[]): Map<number, number[]> {
  const out = new Map<number, Set<number>>()
  for (const f of findings) {
    const sorted = [...new Set(f.tickets)].sort((a, b) => a - b)
    const targets = sorted.length > 1 ? sorted.slice(1) : sorted
    for (const n of targets) {
      const set = out.get(n) ?? new Set<number>()
      for (const m of sorted) if (m !== n) set.add(m)
      out.set(n, set)
    }
  }
  return new Map([...out].map(([n, s]) => [n, [...s].sort((a, b) => a - b)]))
}

/** Whether `from` waits on `target` along blocked_by, directly or through others. */
function waitsOn(byNum: Map<number, number[]>, from: number, target: number): boolean {
  const seen = new Set<number>()
  const stack = [...(byNum.get(from) ?? [])]
  while (stack.length) {
    const n = stack.pop()!
    if (n === target) return true
    if (seen.has(n)) continue
    seen.add(n)
    stack.push(...(byNum.get(n) ?? []))
  }
  return false
}

/** #plan-tickets-review-order: what becomes of each reported edge, in report order, each seeing
 *  the ones before it. An edge the order already holds, directly or through others, is skipped
 *  in silence. An edge that would make a cycle is not added; `refused` says why, one sentence
 *  each, for the plan's end detail. An edge that would give the plan a shape problem it does not
 *  have yet (#plan-shape) is not added to blocked_by: it is a soft order, in `soft`, which
 *  delays its ticket and never blocks it. The soft edges are judged after every blocked_by edge
 *  is in, so none of them says the reverse of the final order, or of an earlier soft edge. */
export function orderEdges(
  tickets: Array<ShapeTicket & { after?: number[] }>,
  edges: OrderEdge[],
): { added: OrderEdge[]; soft: OrderEdge[]; refused: string[] } {
  const byNum = new Map(tickets.map((t) => [t.num, [...t.blockedBy]]))
  const shape = () => [...byNum].map(([num, blockedBy]) => ({ num, blockedBy }))
  const added: OrderEdge[] = []
  const overShape: OrderEdge[] = []
  const refused: string[] = []
  const cycle = (e: OrderEdge, order: 'a blocked_by' | 'a soft order') =>
    `ticket ${nn(e.ticket)} uses what ticket ${nn(e.needs)} builds (${e.finding}), but ${order} on ${nn(e.needs)} would make a cycle, so it is not added.`
  for (const e of edges) {
    if (!byNum.has(e.ticket) || !byNum.has(e.needs) || waitsOn(byNum, e.ticket, e.needs)) continue
    if (waitsOn(byNum, e.needs, e.ticket)) {
      refused.push(cycle(e, 'a blocked_by'))
      continue
    }
    const before = new Set(shapeProblems(planShape(shape())))
    byNum.get(e.ticket)!.push(e.needs)
    if (shapeProblems(planShape(shape())).some((p) => !before.has(p))) {
      byNum.get(e.ticket)!.pop()
      overShape.push(e)
      continue
    }
    added.push(e)
  }
  const after = new Map(tickets.map((t) => [t.num, [...(t.after ?? [])]]))
  const soft: OrderEdge[] = []
  for (const e of overShape) {
    if (waitsOn(byNum, e.ticket, e.needs) || after.get(e.ticket)!.includes(e.needs)) continue
    const both = new Map([...byNum].map(([num, blockedBy]) => [num, [...blockedBy, ...after.get(num)!]]))
    if (waitsOn(both, e.needs, e.ticket)) {
      refused.push(cycle(e, 'a soft order'))
      continue
    }
    after.get(e.ticket)!.push(e.needs)
    soft.push(e)
  }
  return { added, soft, refused }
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
