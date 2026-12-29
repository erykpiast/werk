/**
 * The pure half of the run's decision review. See #build-run-review.
 *
 * When a run ends, one agent reads every decision the run's agents made and every card that its
 * planner and builders proposed. It searches the map for a duplicate or a contradiction, decides
 * where each rule belongs and in which words, and proposes. No card comes from a program before
 * it, so a person reads only what the review placed. The agent accepts nothing. This module holds
 * what needs no live process: what the review reads, the brief it is given, how its answer is
 * read, and the checks on the log that prove it accepted nothing. The process itself is in
 * card-review-run.ts.
 */
import type { Ticket } from './board.ts'
import { proposalsOf } from './decision-pass.ts'
import { cardTextOf, decisionRef, needsCard } from './decisions.ts'
import type { AgentDecision } from './decisions.ts'
import type { Event, Graph, GraphNode } from './types.ts'

/** The time of one review, far above the limit of a build pass: it reads every decision of a
 *  whole run (#build-run-review). `werk run --review-timeout` changes it. */
export const REVIEW_TIMEOUT_MS = 2 * 60 * 60 * 1000
/** How long the review may write nothing. Its subagents write their messages to the same stream,
 *  and one of them can think for a long time over one card. */
export const REVIEW_SILENCE_MS = 10 * 60 * 1000

/** The tools of the review. It reads the map and the files, starts subagents, which get the same
 *  tools, and writes proposals and records through the command line. There is no accept, no
 *  remove and no reopen in the list: the review has no path to them (#build-run-review).
 *  `onlyTools` makes this the whole tool set. */
export const REVIEW_TOOLS = [
  'Read',
  'Grep',
  'Glob',
  'Agent',
  'Bash(date:*)',
  'Bash(werk card-decision:*)',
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

/** The decisions of the run that no card records and no reason closes (#build-run-review). */
export const openDecisions = (tickets: Ticket[]): AgentDecision[] => tickets.flatMap((t) => t.decisions).filter(needsCard)

/**
 * The ids of the proposed cards the review reads: every one that the run left pending. It is a
 * card that a ticket's decision is recorded in, one that answers a card obligation of the ticket,
 * a proposed card under the root of the planned subtree, which is the run's id (#plan-answers),
 * or one that an earlier review of this run proposed before it failed. A card a person accepted
 * is no longer a proposal, so it is not read.
 */
export function reviewScope(g: Graph, o: { run: string; tickets: Ticket[]; events?: Event[] }): string[] {
  const ids = new Set<string>()
  for (const t of o.tickets) {
    for (const d of t.decisions) if (d.card && ghostCard(g, d.card)) ids.add(d.card)
    for (const n of proposalsOf(g, t)) if (n.proposed) ids.add(n.id)
  }
  for (const e of g.ghostEdges) if (e.type === 'refines' && e.to === o.run && ghostCard(g, e.from)) ids.add(e.from)
  const earlier = `card-review:${o.run}:`
  for (const e of o.events ?? []) {
    const id = String(e.payload?.id)
    if (e.type === 'node.proposed' && e.session?.startsWith(earlier) && ghostCard(g, id)) ids.add(id)
  }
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
  const from = tickets.flatMap((t) => t.decisions).filter((d) => d.card === id)
  if (from.length) return `recorded for ${from.map((d) => `${decisionRef(d)} (${d.question})`).join(', ')}`
  return 'the plan, a builder that proposed it directly, or an earlier review of this run'
}

/** The ids from a root down to `id`, along refines links, ghost links included. */
export function mapPath(g: Graph, id: string): string[] {
  const edges = [...g.edges, ...g.ghostEdges].filter((e) => e.type === 'refines')
  const path = [id]
  for (;;) {
    const up = edges.find((e) => e.from === path[0])?.to
    if (!up || path.includes(up)) return path
    path.unshift(up)
  }
}

/** One decision as the review reads it: its card's words, and what it cites. */
export function renderDecision(d: AgentDecision, ticketTitle: string): string {
  const text = cardTextOf(d)
  return [
    `#### ${decisionRef(d)} — ${text.title}`,
    `ticket: ${ticketTitle}; made by the ${d.by} (${d.source})`,
    `question: ${d.question}`,
    `rule: ${d.rule}`,
    `why: ${d.reason}`,
    `chosen: ${d.chosen}`,
    ...text.rejected.map((r) => `rejected: ${r.title} — ${r.whyNot}`),
    ...(d.unchallenged ? [`no other option weighed: ${d.unchallenged}`] : []),
    ...(d.review ? [`review condition: ${d.review}`] : []),
    ...d.cards.map((c) => `cites: #${c}${d.basis?.[c] ? ` — ${d.basis[c]}` : ''}`),
  ].join('\n')
}

/** One part of the decisions file, with the lines it takes, so a worker reads only its own. */
export type ReviewPart = { title: string; count: number; from: number; to: number }

/**
 * The file the review and its subagents read: each open decision under the card it refines, the
 * first card it cites that the map holds, in the parts of the map below the root; then the
 * proposed cards that wait. A run can make hundreds of decisions, too many for one prompt.
 */
export function decisionsFile(g: Graph, tickets: Ticket[], proposals: string[]): { text: string; parts: ReviewPart[] } {
  const card = (id: string) => g.nodes.get(id)?.kind === 'card'
  const title = (id: string) => g.nodes.get(id)?.title ?? id
  const items = tickets
    .flatMap((t) =>
      t.decisions.filter(needsCard).map((d) => {
        const parent = [...d.cards, ...Object.keys(t.cites ?? {})].find(card)
        const path = parent ? mapPath(g, parent) : []
        return { d, t, parent, part: path[1] ?? path[0], key: path.join('/') }
      }),
    )
    // Decisions under no card come last.
    .sort((a, b) => (a.key || '\uffff').localeCompare(b.key || '\uffff'))

  const lines: string[] = []
  const parts: ReviewPart[] = []
  const add = (block: string) => lines.push(...block.split('\n'), '')
  const open = (name: string, count: number) => {
    parts.push({ title: name, count, from: lines.length + 1, to: lines.length + 1 })
    add(`## ${name}`)
  }
  const close = () => {
    const last = parts.at(-1)
    if (last) last.to = lines.length
  }
  items.forEach((x, i) => {
    if (i === 0 || x.part !== items[i - 1]!.part) {
      close()
      open(x.part ? `#${x.part} — ${title(x.part)}` : 'No card on the map', items.filter((y) => y.part === x.part).length)
    }
    if (x.parent && x.parent !== items[i - 1]?.parent)
      add(`### under #${x.parent} — ${title(x.parent)} (${mapPath(g, x.parent).join(' > ')})`)
    add(renderDecision(x.d, x.t.title))
  })
  close()
  if (proposals.length) {
    open('Proposed cards that wait', proposals.length)
    for (const p of proposals) add(p)
    close()
  }
  return { text: lines.join('\n'), parts }
}

/** The whole prompt: the role text from the prompt file, then this run's sizes, time and files.
 *  The same text is in the brief file, for a subagent. */
export function reviewPrompt(
  text: string,
  o: {
    run: string
    open: number
    proposals: number
    parts: ReviewPart[]
    /** The time limit, and the clock time at which it ends. */
    minutes: number
    until: string
    /** The folder of the brief, the rules and the decisions file. */
    dir: string
    /** The folder of the built code. */
    code: string
  },
): string {
  return [
    text.trim(),
    '',
    `## This run: ${o.run}`,
    '',
    `The planned subtree has the root #${o.run}. ${o.open} decision(s) have no card. ${o.proposals} proposed card(s) wait already.`,
    '',
    `Time limit: ${o.minutes} minute(s). Your session ends at ${o.until}, by the clock that \`date\` shows. What you did not record then stays open.`,
    '',
    `- Brief (this text): ${o.dir}/brief.md`,
    `- Rules for cards: ${o.dir}/rules.md`,
    `- Decisions and proposed cards: ${o.dir}/decisions.md`,
    `- Built code: ${o.code}`,
    '',
    '| Part of the map | Items | Lines of decisions.md |',
    '|---|---|---|',
    ...o.parts.map((p) => `| ${p.title} | ${p.count} | ${p.from}-${p.to} |`),
    '',
  ].join('\n')
}

// ---------- the result ----------

export type ReviewNoteKind = 'merged' | 'moved' | 'discarded'
export type ReviewNote = { kind: ReviewNoteKind; card: string; text: string }
export type ReviewGroup = { title: string; cards: Array<{ id: string; sentence: string }> }

/** What the review reports: the proposed cards in thematic groups, and what it merged, moved or
 *  discarded. The program sets the rest: `unknown` names a card of a group that is not in the
 *  map, `alone` says the session had no tool to start a subagent. */
export type ReviewResult = { groups: ReviewGroup[]; notes: ReviewNote[]; unknown?: string[]; alone?: true }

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
 *  id and a note of an unknown kind are dropped. A result with no card stands: a review can find
 *  that no decision needs one, and the board's records say which it read. */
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
  return {
    groups: [...a.groups, ...b.groups],
    notes: [...a.notes, ...b.notes],
    ...(unknown.length ? { unknown } : {}),
    ...(a.alone || b.alone ? { alone: true as const } : {}),
  }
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
