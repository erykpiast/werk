/** One ticket file, as a caller read it from the ticket folder. An archived file is skipped, and its number still counts as a known blocker (#plan-ticket-checks). */
export type TicketFile = { name: string; text: string; archived?: boolean }

/** The label that a set check prints where an own check prints its ticket file. */
export const SET_LABEL = 'ticket set'

/** One failed check. `file` is the ticket file, or the set label for a set check. `blocks` lists the ticket files that must not start; only a blocked_by failure fills it. */
export type Failure = { file: string; check: string; field: string; message: string; blocks: string[] }

/** A ticket that passed its own checks, with the fields the set checks read. */
export type Ticket = { file: string; number: number; cites: string[]; blockedBy: number[]; stories: number[] }

export type CheckInput = {
  files: TicketFile[]
  /** Card ids that some passing ticket must cite. */
  cards?: string[]
  /** The spec's story numbers. Absent means no spec was given, and the stories check is left out (#ui-board-ticket-check-no-spec). */
  spec?: number[]
}

/** `pass`, `fail` and `broken` are the three results that the subverb turns into exit 0, 1 and 2 (#plan-ticket-checks). */
export type CheckResult =
  | { status: 'broken'; problem: string; lines: string[] }
  | { status: 'pass' | 'fail'; failures: Failure[]; passing: string[]; skipped: string[]; lines: string[] }
