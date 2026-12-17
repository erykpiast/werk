import type { BoardView, Column } from '@werk/board'
import type { Card } from '@werk/map'

/** The text that the show operation prints for one card. */
export function formatCard(card: Card): string {
  const lines = [`#${card.id} — ${card.title}`, `status: ${card.status}`]
  if (card.parent) lines.push(`parent: #${card.parent}`)
  if (card.why) lines.push('', card.why)
  if (card.body) lines.push('', card.body)
  return `${lines.join('\n')}\n`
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
