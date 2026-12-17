import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import type { BoardState, Ticket } from '@werk/board'
import { ticketChecks } from '@werk/build'
import type { MapState } from '@werk/map'
import { acceptanceCriteria, ticketFields, whatToBuild } from '@werk/tickets'
import type { TicketDecision, TicketDetail } from '@werk/wire'
import { mapPaths } from './mapfolder.ts'
import { ticketFile } from './ticket-files.ts'

/** How many lines of a session log the drawer shows, and how long one of them may be. */
const LOG_LINES = 80
const LINE_CHARS = 2000

/** The last lines of a session log, oldest first. A log that is not there yet gives none. A relative path is read from the folder that holds the logs (#pipe-builder-running). */
export function logTail(root: string, log: string): string[] {
  const path = isAbsolute(log) ? log : join(mapPaths(root).folder, log)
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .slice(-LOG_LINES)
    .map((line) => line.slice(0, LINE_CHARS))
}

/** Where a decision's card stands: not made until the run ends, then a proposal, accepted, or gone when the map no longer holds it (#ui-board-drawer). */
function stateOf(map: MapState, state: BoardState, decisionId: string, run: string): TicketDecision['state'] {
  if (!state.runs.get(run)?.proposed?.includes(decisionId)) return 'recorded'
  const card = map.cards.get(decisionId)
  if (!card || map.removals.some((removal) => removal.nodes.includes(decisionId))) return 'gone'
  return card.ghost ? 'proposal' : 'accepted'
}

/** The drawer of one ticket: the brief from its file, the live log while a session runs, and the cards its builds made or followed. */
export function ticketDetail(root: string, state: BoardState, map: MapState, ticket: Ticket): TicketDetail {
  const file = ticketFile(root, ticket.id)
  const fields = file ? ticketFields(file.text) : undefined
  const obligations = [...state.obligations.values()].filter((obligation) => obligation.ticket === ticket.id)
  return {
    id: ticket.id,
    brief:
      file && fields
        ? {
            whatToBuild: whatToBuild(file.text),
            criteria: acceptanceCriteria(file.text),
            cites: fields.cites,
            touches: fields.touches,
            checks: ticketChecks(file.text),
          }
        : null,
    log: ticket.column === 'building' && ticket.session ? logTail(root, ticket.session.log) : [],
    decisions: {
      started: obligations.length > 0,
      cards: state.decisions
        .filter((decision) => decision.ticket === ticket.id)
        .map((decision) => ({ id: decision.id, rule: decision.rule, state: stateOf(map, state, decision.id, decision.run) })),
      followed: [...new Set(obligations.flatMap((obligation) => obligation.followed))],
    },
  }
}
