export const COLUMNS = ['blocked', 'ready', 'building', 'merging', 'done'] as const
export type Column = (typeof COLUMNS)[number]

/** Who makes a move: each move of the table names the makers that may make it (#pipe-ticket-moves). */
export const MAKERS = ['agent', 'set-check', 'watch', 'merge-loop', 'trigger', 'builder-loop'] as const
export type Maker = (typeof MAKERS)[number]

export interface Archive {
  by: string
  reason: string
}

/** The retry cap of one build, and the free passes that end it (#build-retry-cap). */
export const RETRY_CAP = 5
export const FREE_PASS_CAP = 6

/** The classes of a red pass that cost the ticket a pass of the cap (#build-retry-cap). Every other class is free. */
export const COUNTED_CLASSES = ['code', 'judge', 'looping'] as const

/** A builder session of a ticket, from its start in the board log until its end (#pipe-builder-running). */
export interface Session {
  id: string
  pid: number
  /** The session log that holds the agent's stream. */
  log: string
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
  /** The branch that holds the ticket's work. A green build moves the ticket to merging with it. */
  branch?: string
  /** How many builds the ticket started. */
  builds: number
  /** Every pass of every build, and the dollars they cost. */
  passes: number
  cost: number
  /** The red passes that count against the cap across every build, and the free ones of the current build. */
  spent: number
  free: number
  /** The session that has a start and no end. Whether its process lives is a fact of the machine, not of the log. */
  session?: Session
}

/** One run of the merge loop over a subtree (#build-run-digest). */
export interface Run {
  id: string
  subtree: string
  /** The process of the loop that holds the run, or null once the loop stopped. */
  pid: number | null
  /** The commit of the pipeline code that runs it, and a hash of its uncommitted changes (#pipe-stamp). */
  stamp: { commit: string; changes?: string }
  startedAt: string
  /** Why the loop stopped without ending the run. */
  stopped?: string
  endedAt?: string
  digest?: string
  /** G2 opens when the run ends, and the person passes it. */
  gate?: 'open' | 'approved'
  approvedBy?: string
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
  runs: Map<string, Run>
  setAside: SetAside[]
  /** How many log lines have a type that no rule knows. The fold keeps them in the log and passes over them. */
  passedOver: number
}

/** The folded board as plain JSON, for the wire: tickets in plan order. */
export interface BoardView {
  tickets: Ticket[]
  runs: Run[]
  /** The tickets whose builder session has a start and no end, and whose process lives (#pipe-builder-running). */
  pulsing: string[]
  setAside: SetAside[]
  target: string | null
}
