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

/** The third pass that ends on the same code tree and the same red ids ends the build: its fingerprint has repeated twice (#build-no-progress). */
export const REPEAT_STOP = 2

/** The red tests of one check that the base commit masked on a pass: they were red on the base too (#build-baseline). */
export interface Masked {
  check: string
  tests: string[]
}

/** A check that ran on a main-line commit with no ticket change in the tree, and where it was seen (#build-main-red). */
export interface MainCheck {
  commit: string
  check: string
  red: boolean
  seen: 'base' | 'held-out'
}

/** The causes a builder may name for the last failure. The check run sets check infrastructure and flaky, so a builder never names them (#build-dispute-cause-set). */
export const NAMEABLE_CAUSES = ['builder-error', 'test-is-wrong', 'spec-gap', 'false-finding', 'conflict'] as const
export type NamedCause = (typeof NAMEABLE_CAUSES)[number]

/** The causes that only the check run sets. A record that names one is refused. */
export const CHECK_CAUSES = ['check-infrastructure', 'infra', 'infrastructure', 'flaky'] as const

/** One grader line that a builder disputes, with its reason (#build-dispute-false-finding-names-lines). */
export interface DisputedLine {
  item: string
  reason: string
}

/** The cause that a builder named for the last failure, with the reason. It is a fact the loop reads, never the builder's text (#build-dispute-builder-names-cause-last). */
export interface Named {
  cause: NamedCause
  reason: string
  /** The one-sentence question that no cited card answers. Set only for a spec gap (#build-dispute-spec-gap-names-question). */
  question?: string
  /** The grader lines the builder disputes. Set only for a false finding. */
  lines?: DisputedLine[]
  /** How many passes the ticket had ended when the record was written: the record belongs to the pass that ends next. */
  passes: number
}

/** The arbiter's ruling on one disputed grader line. A waived line fails the ticket no more; an upheld one stays (#build-dispute). */
export interface Ruling {
  item: string
  ruling: 'waived' | 'upheld'
  reason: string
}

/** A choice that the grader found in a diff that no cited card, followed card or decision gives. Advice for the person: it fails no pass (#build-card-obligation). */
export interface Advice {
  pass: number
  gap: string
}

/** The causes of an arbiter start, and the count of each in one run (#build-arbiter-count). */
export const ARBITER_CAUSES = ['gap', 'dispute'] as const
export type ArbiterCause = (typeof ARBITER_CAUSES)[number]
export type ArbiterCount = Record<ArbiterCause, number>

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
  /** The retry cap that the latest build recorded at its start (#build-retry-cap). */
  cap: number
  /** The fingerprint of each failed pass that cost a pass of the cap, in order. A person who frees a stuck ticket clears it (#build-no-progress). */
  fingerprints: string[]
  /** How often the latest charged failure's fingerprint was seen before: 1 tells the next pass to take a different approach, REPEAT_STOP ends the build. */
  repeat: number
  /** The tests that a base check masked on some pass of the ticket, so the digest lists every test that merged red. */
  masked: Masked[]
  /** The ids of what was red on the latest red pass, and when: another ticket's build reads it to find the same red tests (#build-failure-record). */
  lastRed?: { at: string; ids: string[] }
  /** The session that has a start and no end. Whether its process lives is a fact of the machine, not of the log. */
  session?: Session
  /** Set when the process of the ticket's build died: the pass that died and the failure that the fresh pass reads. The next pass of the same build clears it (#build-died). */
  died?: { pass: number; failure: string; obligation?: string }
  /** The latest grade of the ticket. A later build starts from it (#build-findings-ledger). */
  lastGrade?: Grade
  /** The held-out steps of the ticket, each as its latest pass left it. */
  held?: HeldLine[]
  /** The held-out steps as the final run of the merged tree left them: green, red or not run (#val-heldout-g2). */
  heldFinal?: HeldLine[]
  /** The plan that placed the ticket (#ui-board-plan-id). */
  plan?: string
  /** The run of the latest build, so a pass's cost counts toward that run's budget (#build-run-budget). */
  run?: string
  /** The cause the builder of the latest pass named for the failure before it (#build-dispute-builder-names-cause-last). */
  named?: Named
  /** The rulings of the arbiter on disputed lines, in order. A line is ruled once (#build-dispute). */
  rulings: Ruling[]
  /** The grader lines that the arbiter waived: they fail the ticket no more, in this build or a later one, unless the grader marks a regression. */
  waived: string[]
  /** The question that ended the latest build because the arbiter could not rank its options (#build-arbiter). */
  question?: string
  /** How often the arbiter could not rank the options of a question of this ticket. The second time the first named option stands. */
  blocks: number
  /** The unrecorded choices the grader named, as advice for the digest. */
  advice: Advice[]
  /** Set by the first pass that took the ticket's total past the flag line: the total and the line then (#build-budget-money). */
  overBudget?: { total: number; line: number }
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
  /** True while the run waits for a healthy machine before it builds a ticket again (#build-machine-healthy). */
  waiting?: boolean
  digest?: string
  /** The checks that ran on the main line in this run, one entry per commit, check and place (#build-main-red). */
  mainChecks: MainCheck[]
  /** G2 opens when the run ends, and the person passes it. */
  gate?: 'open' | 'approved'
  approvedBy?: string
  /** The plan whose process started the run, when a Build press did (#ui-board-plan-id). */
  plan?: string
  /** The cards that the decisions of the run became when it ended. Set once (#build-decision-card). */
  proposed?: string[]
  /** The budget in dollars that the run started with, if it has one (#build-run-budget). */
  budget?: number
  /** What the passes of the run's builds cost, in dollars. */
  cost: number
  /** How often the arbiter started in this run, by cause (#build-arbiter-count). */
  arbiter: ArbiterCount
  /** Set when the run withheld a new build because its cost was past the budget: the cost then. */
  budgetSpent?: number
}

/** The steps a plan reaches (#ui-board-plan-events). */
export const PLAN_STEPS = ['spec writer', 'ticket writer', 'placing'] as const
export type PlanStep = (typeof PLAN_STEPS)[number]
export const PLAN_RESULTS = ['ok', 'failed', 'stopped'] as const
export type PlanResult = (typeof PLAN_RESULTS)[number]

/** One plan of a subtree: its start, the step it reached and its end (#ui-board-plan-events). A second plan of the same subtree reuses the id (#ui-board-plan-id). */
export interface Plan {
  id: string
  subtree: string
  /** The process that holds the plan until its end, or null once it ended. */
  pid: number | null
  /** The commit of the pipeline code that runs it, and a hash of its uncommitted changes (#pipe-stamp). */
  stamp: { commit: string; changes?: string }
  startedAt: string
  /** The step the plan reached last, and every step with its time, oldest first. */
  step?: PlanStep
  steps: { step: PlanStep; at: string }[]
  endedAt?: string
  result?: PlanResult
  reason?: string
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

/** What the drawer reads of one build of a ticket beyond the pipeline log: the grade of each of its passes (#ui-board-pipeline). */
export interface BuildHistory {
  grades: Map<number, { lines: GradeLine[]; missing: string[] }>
}

/** When a ticket last moved, and its builds in order. The board's own log holds these; no column of the board needs them. */
export interface TicketHistory {
  since: string
  builds: BuildHistory[]
}

export interface BoardState {
  tickets: Map<string, Ticket>
  /** The history of each ticket that is on the board, by ticket id. */
  history: Map<string, TicketHistory>
  obligations: Map<string, Obligation>
  /** Every decision of every run, in order. */
  decisions: Decision[]
  /** Ticket ids in plan order. */
  order: string[]
  /** The latest recorded target repository. */
  target?: string
  runs: Map<string, Run>
  plans: Map<string, Plan>
  setAside: SetAside[]
  /** How many log lines have a type that no rule knows. The fold keeps them in the log and passes over them. */
  passedOver: number
}

/** The folded board as plain JSON, for the wire: tickets in plan order. */
export interface BoardView {
  tickets: Ticket[]
  runs: Run[]
  plans: Plan[]
  /** The runs and the plans whose process lives now: whether a process lives is a fact of the machine, so the server says which (#build-run-guard). */
  liveRuns: string[]
  livePlans: string[]
  /** The card obligation of every build, and every decision that a builder recorded (#build-card-obligation, #build-agent-decisions). */
  obligations: Obligation[]
  decisions: Decision[]
  /** The tickets whose builder session has a start and no end, and whose process lives (#pipe-builder-running). */
  pulsing: string[]
  setAside: SetAside[]
  target: string | null
}
