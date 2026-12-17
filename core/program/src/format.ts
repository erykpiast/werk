import type { BoardView, Column } from '@werk/board'
import type { ConvoSummary } from '@werk/chat'
import type {
  Card,
  CardStatus,
  KillCriterion,
  MarkEntry,
  Match,
  Note,
  PausedTrace,
  PendingWords,
  Proof,
  RemovedEntry,
  Rollup,
  SetAside,
  StaleTrace,
} from '@werk/map'
import { bodyDiff, checkOps, inlineDiff, rollupLine } from '@werk/map'
import type { ShownLink, ShownMarks } from '@werk/wire'

/** The text that the show operation prints for one card, with each link and its reason, a held link marked. */
export function formatCard(
  card: Card,
  links: ShownLink[] = [],
  waitsOn: string[] = [],
  marks?: ShownMarks,
  proof?: Proof,
  rollup?: Rollup | null,
): string {
  const lines = [`#${card.id} — ${card.title}`]
  if (card.kind !== 'card') lines.push(`kind: ${card.kind}`)
  lines.push(`status: ${card.status}${card.ghost ? ' (proposed)' : ''}`)
  if (waitsOn.length > 0) lines.push(`waits on: ${waitsOn.map((id) => `#${id}`).join(', ')}`)
  if (marks) lines.push(...formatMarks(card.id, marks))
  const counts = rollup && rollupLine(rollup)
  if (counts) lines.push(`rollup: ${counts}`)
  if (card.who) lines.push(`who decides: ${card.who}`)
  if (card.parent) lines.push(`parent: #${card.parent}`)
  if (card.pending?.kind === 'removal') lines.push(`pending: removal${card.pending.reparent ? ', its children move up' : ' with its subtree'}`)
  for (const [label, value] of [
    ['no basis', card.noBasis],
    ['unchallenged', card.unchallenged],
    ['why not', card.whyNot],
    ['url', card.url],
    ['finding', card.finding],
  ] as const) {
    if (value) lines.push(`${label}: ${value}`)
  }
  if (card.pointer) {
    const { conversation, message, start, end, speaker, time, session } = card.pointer
    lines.push(
      `quoted from: conversation ${conversation}, message ${message}, span ${start} to ${end}`,
      `said by: ${speaker} at ${time}, session ${session}`,
    )
  }
  if (card.pending?.kind === 'words') lines.push(...formatProposal(card, card.pending, links))
  else {
    if (card.why) lines.push('', card.why)
    if (card.body) lines.push('', card.body)
  }
  if (card.kills.length > 0) {
    lines.push('', 'kill criteria:')
    for (const [index, kill] of card.kills.entries()) lines.push(`  ${index + 1}. ${formatKill(kill)}`)
  }
  if (links.length > 0) {
    lines.push('', 'links:')
    for (const link of links) {
      const [from, to] = [`#${link.from}`, `#${link.to}`]
      lines.push(`  ${from} --${link.type}--> ${to}${link.held ? ' (held)' : ''}`)
      if (link.why) lines.push(`    ${link.why}`)
      const child = link.rollup && rollupLine(link.rollup)
      if (child) lines.push(`    rollup: ${child}`)
    }
  }
  if (proof) lines.push(...formatProof(proof))
  return `${lines.join('\n')}\n`
}

/** A pending change of words as one inline diff: removed text in [- -], added text in {+ +}, block by block. Words the proposal leaves alone print as they are. */
function formatProposal(card: Card, pending: PendingWords, links: ShownLink[]): string[] {
  const lines = ['pending: a change that the person accepts or discards']
  if (pending.title !== undefined) lines.push(`title: ${inlineDiff(card.title, pending.title)}`)
  if (pending.who !== undefined) lines.push(`who decides: ${inlineDiff(card.who ?? 'not set', pending.who)}`)
  for (const [label, before, after] of [
    ['no basis', card.noBasis, pending.noBasis],
    ['unchallenged', card.unchallenged, pending.unchallenged],
  ] as const)
    if (after !== undefined) lines.push(`${label}: ${inlineDiff(before, after)}`)
  const why = pending.why === undefined ? card.why : inlineDiff(card.why, pending.why)
  if (why) lines.push('', why)
  const checked = pending.ops === undefined ? undefined : checkOps(card.body, pending.ops)
  const body = checked?.ok ? bodyDiff(checked.rows) : card.body
  if (body) lines.push('', body)
  for (const reason of pending.reasons) {
    const old = links.find((link) => link.type === 'depends_on' && link.from === card.id && link.to === reason.to)?.why ?? ''
    lines.push('', `link #${card.id} --depends_on--> #${reason.to}`, `  ${inlineDiff(old, reason.why)}`)
  }
  return lines
}

const proposed = (node: Card) => (node.ghost ? '  (proposed)' : '')

/** The sections after the links: Options with each why-not, Say with each excerpt, Ev with each finding. An empty section is left out. */
function formatProof({ options, excerpts, sources }: Proof): string[] {
  const lines: string[] = []
  if (options.length > 0) {
    lines.push('', 'Options')
    for (const option of options) {
      lines.push(`  ${option.id}  ${option.title}${proposed(option)}`)
      if (option.whyNot) lines.push(`    why not: ${option.whyNot}`)
    }
  }
  if (excerpts.length > 0) {
    lines.push('', 'Say')
    for (const excerpt of excerpts)
      lines.push(`  ${excerpt.id}  ${excerpt.pointer?.speaker ?? 'unknown'}: ${JSON.stringify(excerpt.title)}${proposed(excerpt)}`)
  }
  if (sources.length > 0) {
    lines.push('', 'Ev')
    for (const source of sources) {
      lines.push(`  ${source.id}  ${source.title}${proposed(source)}`)
      if (source.finding) lines.push(`    finding: ${source.finding}`)
    }
  }
  return lines
}

/** The cards that find lists: id, status and title, one line each. */
export function formatWork(cards: { id: string; title: string; status: CardStatus }[]): string {
  if (cards.length === 0) return 'no work to do now\n'
  return `${cards.map((card) => `#${card.id}  ${card.status}  ${card.title}`).join('\n')}\n`
}

/** The matches of a search: id, status and title, one line each. */
export function formatMatches(matches: Match[]): string {
  if (matches.length === 0) return 'no cards match\n'
  return `${matches.map(({ card }) => `#${card.id}  ${card.status}  ${card.title}`).join('\n')}\n`
}

const day = (at: string) => at.slice(0, 10)

/** The stale trace as the card page prints it: the change, the text typed with it, and the link with its reason (#map-trace). */
export function staleLines(id: string, trace: StaleTrace): string[] {
  const lines = [`STALE from #${trace.origin}, ${trace.kind}, ${day(trace.at)}`]
  if (trace.why) lines.push(`  ${trace.why}`)
  lines.push(`  #${id} -> #${trace.origin}${trace.link === 'refines' ? ' (its parent)' : `: ${trace.linkWhy}`}`)
  return lines
}

/** The paused trace as the card page prints it: the postponed card, the cards between it and this one, and the last link. */
export function pausedLines(trace: PausedTrace): string[] {
  const lines = [`PAUSED from #${trace.origin}, postponed, ${day(trace.at)}`]
  if (trace.why) lines.push(`  ${trace.why}`)
  if (trace.via.length > 0) lines.push(`  via ${trace.via.map((card) => `#${card}`).join(', ')} (nearest to #${trace.origin} first)`)
  lines.push(`  last hop: ${trace.last}`)
  return lines
}

/** The marks of one card, each with its trace. A card with no mark prints nothing. */
export function formatMarks(id: string, marks: ShownMarks): string[] {
  const lines: string[] = []
  if (marks.postponed) lines.push('postponed: its work waits, and every card downstream is paused')
  for (const trace of marks.stale) lines.push(...staleLines(id, trace))
  for (const trace of marks.paused) lines.push(...pausedLines(trace))
  return lines
}

/** The marks list: two lines per mark, the kind with the card and its title, then the origin, the reason and the date. A waiting card names its basis. */
export function formatMarkList(entries: MarkEntry[]): string {
  if (entries.length === 0) return 'nothing is marked\n'
  const lines: string[] = []
  for (const entry of entries) {
    lines.push(`${entry.kind} #${entry.id} — ${entry.title}`)
    if (entry.stale) {
      const { origin, kind, at, why } = entry.stale
      lines.push(`  from #${origin}, ${kind}, ${day(at)}${why ? `: ${why}` : ''}`)
    } else if (entry.paused) {
      const { origin, at, via, last } = entry.paused
      lines.push(
        `  from #${origin}, postponed, ${day(at)}${via.length > 0 ? `, via ${via.map((card) => `#${card}`).join(', ')}` : ''}, last hop ${last}`,
      )
    } else lines.push(`  waits on ${entry.waitsOn.map((id) => `#${id}`).join(', ')}`)
  }
  return `${lines.join('\n')}\n`
}

/** One kill criterion on one line, with its state when one is recorded. */
function formatKill(kill: KillCriterion): string {
  const parts: string[] = [kill.form]
  if (kill.form === 'metric')
    parts.push(`${kill.metric} from ${kill.source}, threshold ${kill.threshold}, window ${kill.window}, minimum sample ${kill.minSample}`)
  if (kill.reason) parts.push(kill.reason)
  if (kill.text) parts.push(kill.text)
  if (kill.reviewDate) parts.push(`review ${kill.reviewDate}`)
  if (kill.fallback) parts.push(`fallback #${kill.fallback}`)
  if (kill.state) parts.push(`[${kill.state}${kill.detail ? `: ${kill.detail}` : ''}]`)
  return parts.join(' — ')
}

/** One warning per log line that the fold set aside, printed before the result of a reading verb. */
export function formatWarnings(setAside: SetAside[]): string {
  return setAside.map(({ line, rule }) => `warning: log line ${line} is set aside: ${rule}\n`).join('')
}

/** What is out of the map: one line per removal, with the nodes it took and the children it moved up. */
export function formatRemoved(removals: RemovedEntry[]): string {
  if (removals.length === 0) return 'nothing is removed\n'
  const lines = removals.map((removal) => {
    const others = removal.nodes.filter((id) => id !== removal.id)
    const took = others.length > 0 ? ` (with ${others.map((id) => `#${id}`).join(', ')})` : ''
    const moved = removal.reparented.length > 0 ? `, children moved up: ${removal.reparented.map((id) => `#${id}`).join(', ')}` : ''
    return `#${removal.id} — ${removal.title}${took}${moved}`
  })
  return `${lines.join('\n')}\n`
}

/** The inbox: one block per note with its card and log position, and a label on a note about earlier words. */
export function formatInbox(notes: Note[]): string {
  if (notes.length === 0) return 'no notes\n'
  return notes.map((note) => `${note.line}  #${note.id}  ${note.actor}${note.earlier ? '  (about earlier words)' : ''}\n${note.text}\n`).join('\n')
}

/** The conversations: one line each, with its name, session, turn count and last activity. */
export function formatConvos(convos: ConvoSummary[]): string {
  if (convos.length === 0) return 'no conversations\n'
  return `${convos.map((c) => `${c.name}  session ${c.session || '-'}  ${c.turns} turns  last activity ${c.lastActivity || '-'}`).join('\n')}\n`
}

export interface VerbLine {
  name: string
  summary: string
  usage: string
}

/** The list of registered verbs, each with its usage and what it does. */
export function formatVerbList(verbs: VerbLine[]): string {
  const width = Math.max(0, ...verbs.map((verb) => verb.usage.length))
  return `${['werk verbs:', ...verbs.map((verb) => `  ${verb.usage.padEnd(width)}  ${verb.summary}`)].join('\n')}\n`
}

/** The ticket operations, each with its usage and what it does. */
export function formatSubverbList(subs: VerbLine[]): string {
  const width = Math.max(0, ...subs.map((sub) => sub.usage.length))
  return `${['werk ticket operations:', ...subs.map((sub) => `  ${sub.usage.padEnd(width)}  ${sub.summary}`)].join('\n')}\n`
}

const BOARD_COLUMNS: Column[] = ['blocked', 'ready', 'building', 'merging', 'done']

/** The board: each column with its tickets in plan order, then the archived tickets with who archived them and why, then every set-aside line. */
export function formatBoard(view: BoardView): string {
  const lines: string[] = []
  const live = view.tickets.filter((ticket) => !ticket.archived)
  for (const column of BOARD_COLUMNS) {
    const here = live.filter((ticket) => ticket.column === column)
    lines.push(`${column} (${here.length})`)
    for (const ticket of here) {
      const note = column === 'blocked' && ticket.reason ? `  — ${ticket.reason}` : view.pulsing.includes(ticket.id) ? '  [running]' : ''
      lines.push(`  ${ticket.id}  ${ticket.title}${note}`)
    }
  }
  const archived = view.tickets.filter((ticket) => ticket.archived)
  lines.push(`archived (${archived.length})`)
  for (const ticket of archived) {
    lines.push(`  ${ticket.id}  ${ticket.title}  [${ticket.column}]  archived by ${ticket.archived?.by}: ${ticket.archived?.reason}`)
  }
  if (view.setAside.length > 0) {
    lines.push(`set aside (${view.setAside.length})`)
    for (const line of view.setAside) lines.push(`  line ${line.line}: ${line.type}${line.id ? ` ${line.id}` : ''}: ${line.why}`)
  }
  return `${lines.join('\n')}\n`
}
