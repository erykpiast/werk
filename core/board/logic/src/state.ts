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

/** One line of a grade: the verdict on one item, with its gap (#pipe-grader). A line passes at a score of 3 or more, or when a later grade does not hold its low score against the ticket. */
export interface GradeLine {
  /** `criterion-N` for the N-th acceptance criterion, `card:<id>` for a card, or `scope`. */
  item: string
  /** From 1 to 5. */
  score: number
  /** The unmet criterion, contradiction or out-of-scope behaviour, with the file, line or test that shows it. Empty on a pass. */
  gap: string
  /** The gap needs a decision that no builder can make. */
  decision: boolean
  /** The line passed at an earlier grade and a change since then broke it. */
  regression: boolean
  /** Whether the line counts as met. It is the verdict of the grade, which the converge rule sets from the score (#pipe-grader-converge). */
  passed: boolean
}

/** One held-out step of a ticket and how it ended in the latest pass that ran it (#val-heldout-own). `left` means the step left the gate. */
export interface HeldLine {
  step: string
  text: string
  result: 'green' | 'red' | 'left' | 'not-run'
  note: string
}

/** A grade of one pass: a line for each item that the grader judged, and the items it left out (#build-judge-reask). */
export interface Grade {
  pass: number
  lines: GradeLine[]
  missing: string[]
}

/** The decision log that a blocking event names: its path, its number of events and its number of cards (#plan-ticket-watch-seen). */
export interface LogSeen {
  path: string
  events: number
  cards: number
}

/** The changed cited cards that hold a ticket in blocked, with the kinds of change. */
export interface Marked {
  changes: { card: string; kinds: string[] }[]
  log: LogSeen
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
  /** Set while a changed cited card holds the ticket in blocked: what changed, and the decision log the watch read. Only a place of the subtree clears it (#plan-ticket-watch). */
  marked?: Marked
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
  /** The latest grade of the ticket. A later build starts from it (#build-findings-ledger). */
  lastGrade?: Grade
  /** The held-out steps of the ticket, each as its latest pass left it. */
  held?: HeldLine[]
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
  /** The cards that the decisions of the run became when it ended. Set once (#build-decision-card). */
  proposed?: string[]
}

/** A board log line that the fold read and refused, with the reason. */
export interface SetAside {
  line: number
  type: string
  id?: string
  why: string
}

/** One answer a builder weighed for a decision, with what it gives or why it lost. */
export interface DecisionOption {
  label: string
  why: string
}

/** A decision a builder made for a choice that no card gives. It lives on the board until the run ends, when it becomes a proposed card (#build-agent-decisions). */
export interface Decision {
  /** The ticket word and the decision's number among the ticket's decisions, as in `v0-41-d1`. */
  id: string
  ticket: string
  run: string
  obligation: string
  question: string
  options: DecisionOption[]
  /** The place of the chosen option in the list, so it never counts among the rejected ones (#build-decision-card). */
  chosen: number
  rule: string
  why: string
  /** The condition under which the choice should be reviewed. It becomes the card's kill criterion. */
  review: string
  /** The card the decision refines. */
  card: string
  /** The other cards the choice rests on, with what it takes from each. */
  basis: { card: string; reason: string }[]
  /** The builder's statement that no other option was weighed. Present only on a decision of one option. */
  unchallenged?: string
}

/** The card obligation of one build: open until a decision or a record of no new decision closes it (#build-card-obligation). The map shows none. */
export interface Obligation {
  id: string
  ticket: string
  run: string
  /** The cards the ticket cites. */
  cards: string[]
  status: 'open' | 'decided' | 'followed'
  /** The cards a record of no new decision names. */
  followed: string[]
  /** How many decisions of the build name the obligation. */
  decisions: number
}

export interface BoardState {
  tickets: Map<string, Ticket>
  obligations: Map<string, Obligation>
  /** Every decision of every run, in order. */
  decisions: Decision[]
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
  /** The card obligation of every build, and every decision that a builder recorded (#build-card-obligation, #build-agent-decisions). */
  obligations: Obligation[]
  decisions: Decision[]
  /** The tickets whose builder session has a start and no end, and whose process lives (#pipe-builder-running). */
  pulsing: string[]
  setAside: SetAside[]
  target: string | null
}
