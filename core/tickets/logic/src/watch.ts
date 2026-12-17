import { type CardChange, cardChanges, type VersionEvent } from './versions.ts'

/** The part of a board ticket that the watch reads. */
export interface WatchTicket {
  id: string
  column: string
  reason: string
  /** The version of each cited card that the plan recorded. */
  cites: Record<string, number>
  archived?: unknown
}

/** The decision log that the watch checked: where it came from, and how big it is (#plan-ticket-watch-seen). */
export interface LogSource {
  path: string
  events: number
  cards: number
}

export interface WatchInput {
  /** The decision log, and the board log that holds the tickets. They belong to one project only when they sit in one folder (#plan-ticket-watch-folder). */
  logPath: string
  boardPath: string
  events: VersionEvent[]
  /** The number of cards in the map that the log folds to. */
  cards: number
  tickets: Iterable<WatchTicket>
  /** The subtrees with a run in progress. The watch marks none of their tickets (#build-map-pinned). */
  running: ReadonlySet<string>
}

/** One ticket to block: the reason names each changed card and the kind of change. */
export interface Mark {
  id: string
  reason: string
  changes: { card: string; kinds: string[] }[]
  source: LogSource
}

export const MARK_PREFIX = 'cited card changed: '

/** The subtree a ticket id belongs to: the part before the slash. */
export const subtreeOf = (ticketId: string): string => ticketId.slice(0, ticketId.indexOf('/'))

const folderOf = (path: string): string => path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')))

/**
 * The tickets that a change to a cited card blocks. Only a ready or blocked ticket that is not archived is marked, and a ticket already blocked for the same reason is not marked twice.
 * A log with no board beside it is no source for these tickets: nothing is compared and nothing is marked.
 */
export function watchTickets(input: WatchInput): Mark[] {
  if (folderOf(input.logPath) !== folderOf(input.boardPath)) return []
  const source: LogSource = { path: input.logPath, events: input.events.length, cards: input.cards }
  const all = cardChanges(input.events)
  const marks: Mark[] = []
  for (const ticket of input.tickets) {
    if (ticket.archived !== undefined || (ticket.column !== 'ready' && ticket.column !== 'blocked')) continue
    if (input.running.has(subtreeOf(ticket.id))) continue
    const changes = Object.entries(ticket.cites).flatMap(([card, version]) => {
      const kinds = changesAfter(all, card, version)
      return kinds.length > 0 ? [{ card, kinds }] : []
    })
    if (changes.length === 0) continue
    const reason = `${MARK_PREFIX}${changes.map(({ card, kinds }) => `#${card} ${kinds.join(', ')}`).join('; ')}`
    if (ticket.column === 'blocked' && ticket.reason === reason) continue
    marks.push({ id: ticket.id, reason, changes, source })
  }
  return marks
}

function changesAfter(all: CardChange[], card: string, version: number): string[] {
  const kinds: string[] = []
  for (const change of all) if (change.card === card && change.line > version && !kinds.includes(change.kind)) kinds.push(change.kind)
  return kinds
}

/** The cards of a subtree that no ticket cites: the cards-cited check against the board's own record of what each ticket cites. */
export function uncitedCards(subtreeCards: string[], tickets: Iterable<Pick<WatchTicket, 'cites' | 'archived'>>): string[] {
  const cited = new Set<string>()
  for (const ticket of tickets) if (ticket.archived === undefined) for (const card of Object.keys(ticket.cites)) cited.add(card)
  return subtreeCards.filter((card) => !cited.has(card))
}
