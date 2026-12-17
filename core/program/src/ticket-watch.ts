import { watchTickets, subtreeOf, uncitedCards } from '@werk/tickets'
import type { Ticket } from '@werk/board'
import type { BoardAccess } from './board-ops.ts'
import { commit, event } from './board-write.ts'
import { isAlive } from './lock.ts'
import { subtreeCards } from './place.ts'

export interface TicketWatch {
  /** Compares the open tickets with the decision log, and runs the cards-cited check for each card added since the last run. It never throws. */
  run(): Promise<void>
}

const open = (ticket: Ticket) => ticket.archived === undefined && (ticket.column === 'ready' || ticket.column === 'blocked')

/**
 * The ticket watch (#plan-ticket-watch): a program that compares the version each open ticket recorded for each cited card with the card's current version.
 * It runs when the server opens the project and each time the decision log grows, so a change made while no server ran is caught at the next start.
 * A failed run writes an error, marks nothing, and leaves the next run to try again.
 */
export function createTicketWatch(board: BoardAccess): TicketWatch {
  /** How many lines of the decision log an earlier run has seen. Unset before the first run: the first run re-checks no subtree. */
  let seen: number | undefined
  let chain: Promise<void> = Promise.resolve()

  async function once(): Promise<void> {
    const events = await board.readMapEvents()
    const added = seen === undefined ? [] : events.slice(seen)
    seen = events.length
    const state = await board.read()
    const tickets = [...state.tickets.values()]
    if (!tickets.some(open)) return
    const map = await board.readMap()
    const running = new Set([...state.runs.values()].filter((run) => !run.endedAt && run.pid !== null && isAlive(run.pid)).map((run) => run.subtree))
    const marks = watchTickets({ logPath: board.logPath, boardPath: board.boardPath, events, cards: map.cards.size, tickets, running })
    if (marks.length > 0) {
      await board.write(async (current, append) => {
        for (const mark of marks) {
          const ticket = current.tickets.get(mark.id)
          // The board may have moved since the read: a ticket that is no longer open is left as it is.
          if (!ticket || !open(ticket)) continue
          await commit(current, append, event('board:marked', 'watch', { id: mark.id, reason: mark.reason, changes: mark.changes, log: mark.source }))
        }
      })
    }

    // A card added under a subtree with open tickets runs that subtree's cards-cited check again. It is reported and blocks no ticket.
    const subtrees = new Set(tickets.filter(open).map((ticket) => subtreeOf(ticket.id)))
    const checked = new Set<string>()
    for (const change of added) {
      if (change.type !== 'map:node-added' || change.kind !== 'card' || typeof change.id !== 'string') continue
      for (const subtree of subtrees) {
        if (checked.has(subtree) || !isWithin(map.cards, change.id, subtree)) continue
        checked.add(subtree)
        const missing = uncitedCards(
          subtreeCards(map, subtree),
          [...(await board.read()).tickets.values()].filter((t) => subtreeOf(t.id) === subtree),
        )
        if (missing.length > 0)
          console.warn(
            `werk: cards-cited check of ${subtree} after #${change.id} was added: no ticket cites ${missing.map((id) => `#${id}`).join(', ')}`,
          )
        await board.write((current, append) =>
          commit(current, append, event('board:cards-rechecked', 'watch', { subtree, card: change.id, missing })),
        )
      }
    }
  }

  return {
    run() {
      const next = chain.then(once).catch((error) => {
        console.error('werk: ticket watch failed:', error)
      })
      chain = next
      return next
    },
  }
}

/** Whether a card is the subtree's top card or sits below it. */
function isWithin(cards: ReadonlyMap<string, { parent: string | null }>, id: string, subtree: string): boolean {
  for (let at: string | null | undefined = id, hops = 0; at != null && hops < 1000; at = cards.get(at)?.parent, hops++)
    if (at === subtree) return true
  return false
}
