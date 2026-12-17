import type { BoardEvent } from './events.ts'
import type { BoardState, GradeLine, TicketHistory } from './state.ts'

const historyOf = (state: BoardState, id: string, at: string): TicketHistory => {
  const found = state.history.get(id)
  if (found) return found
  const made: TicketHistory = { since: at, builds: [] }
  state.history.set(id, made)
  return made
}

/**
 * Keeps what the drawer of a ticket needs and the board does not: when the ticket last moved, and the grade of each pass of each build (#ui-board-drawer).
 * It runs after an event that the fold accepted and applied, so every id it reads is on the board.
 */
export function recordHistory(state: BoardState, event: BoardEvent): void {
  const id = event.id
  if (typeof id !== 'string') return
  switch (event.type) {
    case 'board:planned':
      // A replan keeps the ticket where it is, so the time it has been there stays as it was.
      if (!state.history.has(id)) state.history.set(id, { since: event.at, builds: [] })
      return
    case 'board:moved':
      historyOf(state, id, event.at).since = event.at
      return
    case 'board:build-started':
      historyOf(state, id, event.at).builds.push({ grades: new Map() })
      return
    case 'board:graded': {
      const builds = historyOf(state, id, event.at).builds
      const build = builds.at(-1)
      if (build) build.grades.set(event.pass as number, { lines: event.lines as GradeLine[], missing: event.missing as string[] })
    }
  }
}
