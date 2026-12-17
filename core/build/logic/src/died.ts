import type { Ticket } from '@werk/board'
import { ticketWord } from './naming.ts'

/** The class of a pass whose process died. It is not a counted class, so the pass is free (#build-retry-cap). */
export const DIED_CLASS = 'died'

/** One event that the server writes for a dead build: a type and its fields. */
export type DeathEvent = { type: string; [field: string]: unknown }

export interface DeadBuild {
  ticket: string
  /** The run whose loop held the build, read from the session's id. */
  run?: string
  pass: number
  build?: number
  events: DeathEvent[]
}

/** What the fresh pass reads as the last failure. */
export const diedFailure = (pass: number): string =>
  `the process of pass ${pass} died before the pass ended: a kill, a crash or a machine that slept. What it did not commit is lost, and the branch holds the rest.`

/** The run, build and pass that a session id names: the run, the ticket's word, then `b<build>.p<pass>`. */
export function readSession(ticketId: string, session: string): { run: string; build: number; pass: number } | undefined {
  const word = ticketWord(ticketId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`^(.+)\\.${word}\\.b(\\d+)\\.p(\\d+)$`).exec(session)
  return match ? { run: match[1] as string, build: Number(match[2]), pass: Number(match[3]) } : undefined
}

/**
 * The dead builds of the board: a building ticket whose session has a start, no end, and a process that is gone (#build-died). Each comes with the events that
 * end it. The dead pass is red with no cost and no wall time, it is of no counted class, and the build records the death as the failure that the fresh pass reads.
 * A build whose process is alive is left alone, whichever server started it. `skip` names the tickets that a person's stop already settles.
 */
export function deadBuilds(
  tickets: Ticket[],
  alive: (pid: number) => boolean,
  obligationOf: (ticket: string) => string | undefined,
  skip: (ticket: Ticket) => boolean = () => false,
): DeadBuild[] {
  const dead: DeadBuild[] = []
  for (const ticket of tickets) {
    const session = ticket.session
    if (ticket.column !== 'building' || !session || alive(session.pid) || skip(ticket)) continue
    const named = readSession(ticket.id, session.id)
    const pass = named?.pass ?? ticket.passes + 1
    dead.push({
      ticket: ticket.id,
      ...(named ? { run: named.run, build: named.build } : {}),
      pass,
      events: [
        { type: 'board:pass-ended', id: ticket.id, pass, result: 'red', class: DIED_CLASS, cost: 0, wallMs: 0 },
        { type: 'board:session-ended', id: ticket.id, session: session.id },
        {
          type: 'board:build-died',
          id: ticket.id,
          pass,
          failure: diedFailure(pass),
          ...(obligationOf(ticket.id) ? { obligation: obligationOf(ticket.id) } : {}),
        },
      ],
    })
  }
  return dead
}
