/**
 * The pure half of the run's card review. See #build-run-review.
 *
 * When a run ends, one agent reworks the cards that the run's planner and builders proposed:
 * it searches the map for a duplicate or a contradiction, decides where each rule belongs, and
 * proposes the reworked card again. The agent accepts nothing. This module holds what needs no
 * live process: which cards the review reads, the brief it is given, how its answer is read,
 * and the checks on the log that prove it accepted nothing. The process itself is in
 * card-review-run.ts.
 */
import type { Ticket } from './board.ts'
import { proposalsOf } from './decision-pass.ts'
import type { Event, Graph, GraphNode } from './types.ts'

/** The tools of the review. It reads the map and the files, and it writes proposals through the
 *  command line. There is no accept, no remove and no reopen in the list: the review has no path
 *  to them (#build-run-review). `onlyTools` makes this the whole tool set. */
export const REVIEW_TOOLS = [
  'Read',
  'Grep',
  'Glob',
  'Bash(werk show:*)',
  'Bash(werk search:*)',
  'Bash(werk add:*)',
  'Bash(werk link:*)',
  'Bash(werk unlink:*)',
  'Bash(werk kill:*)',
  'Bash(werk edit:*)',
  'Bash(werk status:*)',
  'Bash(werk discard:*)',
  'Bash(werk propose:*)',
]

const ghostCard = (g: Graph, id: string): GraphNode | undefined => {
  const n = g.nodes.get(id)
  return n?.kind === 'card' && n.proposed ? n : undefined
}

/**
 * The ids of the cards the review reads: every proposed card that the run's planner and builders
 * left pending. A builder's card is one that a ticket's decision became, or one that answers a
 * card obligation of the ticket. A planner's card is a proposed card under the root of the
 * planned subtree, which is the run's id (#plan-answers). A card a person accepted is no longer
 * a proposal, so it is not read.
 */
export function reviewScope(g: Graph, o: { run: string; tickets: Ticket[] }): string[] {
  const ids = new Set<string>()
  for (const t of o.tickets) {
    for (const d of t.decisions) if (d.card && ghostCard(g, d.card)) ids.add(d.card)
    for (const n of proposalsOf(g, t.id)) if (n.proposed) ids.add(n.id)
  }
  for (const e of g.ghostEdges) if (e.type === 'refines' && e.to === o.run && ghostCard(g, e.from)) ids.add(e.from)
  return [...ids]
}

/** The ghost cards of `g` that appeared after log position `fromSeq`, by the `node.proposed`
 *  events of the log. These are what the review itself proposed. */
export function proposedSince(events: Event[], fromSeq: number): string[] {
  return events
    .filter((e) => e.seq > fromSeq && e.type === 'node.proposed' && e.payload?.kind !== 'option')
    .map((e) => String(e.payload.id))
}

/** One card as the review reads it: its words and every link it holds, ghost links included. */
export function renderProposal(g: Graph, id: string, origin: string): string {
  const n = g.nodes.get(id)
  if (!n) return `### #${id}\n(not in the map)`
  const edges = [...g.edges, ...g.ghostEdges]
  const title = (x: string) => g.nodes.get(x)?.title ?? x
  const lines = [`### #${n.id} — ${n.title}`, `origin: ${origin}`, `status: ${n.status ?? 'open'}${n.who ? `, decided by: ${n.who}` : ''}`]
  const parent = edges.find((e) => e.type === 'refines' && e.from === id)
  lines.push(`parent: ${parent ? `#${parent.to} — ${title(parent.to)}` : '(none)'}`)
  if (n.why) lines.push(`why: ${n.why}`)
  if (n.body) lines.push('', n.body)
  const basis = edges.filter((e) => e.type === 'depends_on' && e.from === id)
  if (basis.length) lines.push('', 'depends_on:', ...basis.map((e) => `- #${e.to} — ${title(e.to)}${e.why ? `: ${e.why}` : ''}`))
  else if (n.noBasis) lines.push('', `depends_on: none, on record as intended${n.noBasisWhy ? `: ${n.noBasisWhy}` : ''}`)
  const options = edges.filter((e) => e.type === 'alternative_to' && e.to === id).map((e) => g.nodes.get(e.from))
  if (options.length)
    lines.push('', 'rejected options:', ...options.map((o) => `- ${o?.title ?? ''}${o?.why_not ? ` — ${o.why_not}` : ''}`))
  else if (n.noAlternative)
    lines.push('', `rejected options: none, on record as intended${n.noAlternativeWhy ? `: ${n.noAlternativeWhy}` : ''}`)
  if (n.kill?.length) lines.push('', 'review condition:', ...n.kill.map((k) => `- ${k.text ?? k.metric ?? k.form}`))
  return lines.join('\n')
}

/** Where a card of the run came from, for the review's brief. */
export function originOf(tickets: Ticket[], id: string): string {
  for (const t of tickets) {
    const d = t.decisions.find((x) => x.card === id)
    if (d) return `a decision of the builder of ticket ${t.id} (${d.decision}): ${d.question}`
  }
  return 'the plan, or a builder that proposed it directly'
}

/** The whole prompt: the role text from the prompt file, then the run's cards. */
export function reviewPrompt(text: string, g: Graph, o: { run: string; tickets: Ticket[]; scope: string[] }): string {
  return [
    text.trim(),
    '',
    `## The run: ${o.run}`,
    '',
    `The planned subtree has the root #${o.run}. These ${o.scope.length} proposed card${o.scope.length === 1 ? '' : 's'} wait for a person. Review each one.`,
    '',
    ...o.scope.map((id) => renderProposal(g, id, originOf(o.tickets, id)) + '\n'),
  ].join('\n')
}

// ---------- the result ----------

export type ReviewNoteKind = 'merged' | 'moved' | 'discarded'
export type ReviewNote = { kind: ReviewNoteKind; card: string; text: string }
export type ReviewGroup = { title: string; cards: Array<{ id: string; sentence: string }> }

/** What the review reports: the proposed cards in thematic groups, and what it merged, moved or
 *  discarded. `unknown` names a card of a group that is not in the map: the program sets it. */
export type ReviewResult = { groups: ReviewGroup[]; notes: ReviewNote[]; unknown?: string[] }

/** The review's end: its result, or why it did not run to an end. The run goes on to G2 either
 *  way (#build-run-review). */
export type ReviewOutcome = { ran: true; result: ReviewResult } | { ran: false; why: string }

const KINDS = new Set<string>(['merged', 'moved', 'discarded'])
const idOf = (x: unknown) => (typeof x === 'string' ? x.replace(/^#/, '').trim() : '')
const oneLine = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '')

/** The JSON object (or the bare list of groups) in the review's answer: a fenced block, then the
 *  outermost object, then the outermost list. The first that holds groups wins. */
function extractAnswer(answer: string): unknown {
  const fenced = answer.match(/```(?:json)?\s*\n([\s\S]*?)```/)
  const span = (open: string, close: string) => answer.slice(answer.indexOf(open), answer.lastIndexOf(close) + 1)
  for (const c of [fenced?.[1], span('{', '}'), span('[', ']')]) {
    if (!c?.trim()) continue
    try {
      const value = JSON.parse(c)
      if (Array.isArray(value) || Array.isArray(value?.groups)) return value
    } catch {
      // The next form.
    }
  }
  return undefined
}

/** The result in the review's answer, or why it cannot be read. An empty group, a card with no
 *  id and a note of an unknown kind are dropped. An answer with no card at all is unreadable:
 *  the review had cards to read, so a report of none says it did not finish. */
export function parseReview(answer: string): ReviewResult | string {
  const raw = extractAnswer(answer)
  const obj = Array.isArray(raw) ? { groups: raw } : (raw as { groups?: unknown; notes?: unknown } | undefined)
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.groups)) return 'its answer holds no list of groups'
  const groups: ReviewGroup[] = []
  for (const g of obj.groups as Array<{ title?: unknown; cards?: unknown }>) {
    const cards = (Array.isArray(g?.cards) ? (g.cards as Array<{ id?: unknown; sentence?: unknown }>) : [])
      .map((c) => ({ id: idOf(c?.id), sentence: oneLine(c?.sentence) }))
      .filter((c) => c.id)
    if (cards.length) groups.push({ title: oneLine(g?.title) || 'Other', cards })
  }
  if (!groups.length) return 'its answer lists no card'
  const notes: ReviewNote[] = (Array.isArray(obj.notes) ? (obj.notes as Array<{ kind?: unknown; card?: unknown; text?: unknown }>) : [])
    .filter((n) => typeof n?.kind === 'string' && KINDS.has(n.kind))
    .map((n) => ({ kind: n.kind as ReviewNoteKind, card: idOf(n.card), text: oneLine(n.text) }))
    .filter((n) => n.card || n.text)
  return { groups, notes }
}

/** The cards of a result's groups that `exists` does not find in the map. */
export function unknownCards(result: ReviewResult, exists: (id: string) => boolean): string[] {
  return [...new Set(result.groups.flatMap((g) => g.cards.map((c) => c.id)).filter((c) => !exists(c)))]
}

/** A later review of new cards joins an earlier result of the same run. */
export function joinResults(a: ReviewResult, b: ReviewResult): ReviewResult {
  const unknown = [...new Set([...(a.unknown ?? []), ...(b.unknown ?? [])])]
  return { groups: [...a.groups, ...b.groups], notes: [...a.notes, ...b.notes], ...(unknown.length ? { unknown } : {}) }
}

// ---------- the guard: the review accepts nothing ----------

const ACCEPT = /(?:^|[\s;&|(`'"])(?:werk|\S*cli\.ts)(?:\s+--?\S+)*\s+accept(?:\s|$)/

/** A shell command that runs the accept verb. The review's stream is watched for it, and the
 *  session ends at the first one. */
export const attemptsAccept = (command: string): boolean => ACCEPT.test(command)

/** The cards that an accept made real, when the accept carries the review's session tag
 *  (#agents-cli-args). The tag marks a command of the review's own session, whatever actor the
 *  command names. An accept with no tag or another tag is a person's, and it is not the review's. */
export function acceptedByReview(events: Event[], session: string): string[] {
  return [...new Set(events.filter((e) => e.type === 'change.accepted' && e.session === session).map((e) => String(e.payload?.id)))]
}

/** The session tag of one review: unique to the review, so no other session shares it. */
export const reviewSession = (run: string, nonce: string): string => `card-review:${run}:${nonce}`
