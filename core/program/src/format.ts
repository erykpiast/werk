import type { BoardView, Column } from '@werk/board'
import type { ConvoSummary } from '@werk/chat'
import type { Card, KillCriterion, Match, Note, Proof, RemovedEntry, SetAside } from '@werk/map'
import type { ShownLink } from '@werk/wire'

/** The text that the show operation prints for one card, with each link and its reason, a held link marked. */
export function formatCard(card: Card, links: ShownLink[] = [], waitsOn: string[] = [], proof?: Proof): string {
  const lines = [`#${card.id} — ${card.title}`]
  if (card.kind !== 'card') lines.push(`kind: ${card.kind}`)
  lines.push(`status: ${card.status}${card.ghost ? ' (proposed)' : ''}`)
  if (waitsOn.length > 0) lines.push(`waits on: ${waitsOn.map((id) => `#${id}`).join(', ')}`)
  if (card.who) lines.push(`who decides: ${card.who}`)
  if (card.parent) lines.push(`parent: #${card.parent}`)
  if (card.pending) lines.push(`pending: removal${card.pending.reparent ? ', its children move up' : ' with its subtree'}`)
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
  if (card.why) lines.push('', card.why)
  if (card.body) lines.push('', card.body)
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
    }
  }
  if (proof) lines.push(...formatProof(proof))
  return `${lines.join('\n')}\n`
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

/** The matches of a search: id, status and title, one line each. */
export function formatMatches(matches: Match[]): string {
  if (matches.length === 0) return 'no cards match\n'
  return `${matches.map(({ card }) => `#${card.id}  ${card.status}  ${card.title}`).join('\n')}\n`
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
    for (const ticket of here) lines.push(`  ${ticket.id}  ${ticket.title}${column === 'blocked' && ticket.reason ? `  — ${ticket.reason}` : ''}`)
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
