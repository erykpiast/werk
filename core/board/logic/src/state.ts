export const COLUMNS = ['blocked', 'ready', 'building', 'merging', 'done'] as const
export type Column = (typeof COLUMNS)[number]

/** Who makes a move: each move of the table names the makers that may make it (#pipe-ticket-moves). */
export const MAKERS = ['agent', 'set-check', 'watch', 'merge-loop', 'trigger', 'builder-loop'] as const
export type Maker = (typeof MAKERS)[number]

export interface Archive {
  by: string
  reason: string
}

export interface Ticket {
  id: string
  title: string
  blockedBy: string[]
  /** The modules the ticket changes, as its file names them. */
  touches: string[]
  /** The version of each card the ticket cites, as the plan recorded it: the decision log position of the card's latest change that counts, or 0 (#plan-ticket-watch). */
  cites: Record<string, number>
  column: Column
  reason: string
  /** The actor and reason of the latest archive. It is set only while the ticket is archived. */
  archived?: Archive
}

/** A board log line that the fold read and refused, with the reason. */
export interface SetAside {
  line: number
  type: string
  id?: string
  why: string
}

export interface BoardState {
  tickets: Map<string, Ticket>
  /** Ticket ids in plan order. */
  order: string[]
  /** The latest recorded target repository. */
  target?: string
  setAside: SetAside[]
  /** How many log lines have a type that no rule knows. The fold keeps them in the log and passes over them. */
  passedOver: number
}

/** The folded board as plain JSON, for the wire: tickets in plan order. */
export interface BoardView {
  tickets: Ticket[]
  setAside: SetAside[]
  target: string | null
}
