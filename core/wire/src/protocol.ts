import type { BoardView, Column, GradeLine, Ticket } from '@werk/board'
import type { AskDecision, ChatLine, ChatSettings, ConvoSummary, OpenAsk, OpenTurn, QuestionAnswer, SentImage } from '@werk/chat'
import type {
  AddRequest,
  Card,
  CardStatus,
  EditRequest,
  KillRequest,
  KillStateRequest,
  LinkRequest,
  Link,
  IndexNode,
  MarkEntry,
  MoveRequest,
  Match,
  PausedTrace,
  ProposeRequest,
  RederiveRequest,
  Rollup,
  ReopenRequest,
  StaleTrace,
  Note,
  Proof,
  RemoveRequest,
  RemovedEntry,
  RetitleRequest,
  SetAside,
  StatusRequest,
  UnlinkRequest,
} from '@werk/map'
import type { Cost, PipelineView, Stamp } from '@werk/pipeline'

/** Who a write says made it: a claim of the actor, and the session tag of the pipeline agent. The core's identity port reads them. */
export interface WhoCalls {
  actor?: string
  session?: string
}

export interface BriefCard {
  id: string
  title: string
  why: string
  body: string
  options: { title: string; whyNot: string }[]
}

/** What a builder pass is given about its ticket: the ticket file, the spec lines of its stories, the cards it cites with their rejected options, and its checks (#build-implement). */
export interface RunBrief {
  ticket: string
  title: string
  subtree: string
  /** The ticket file as it stands. */
  text: string
  stories: string[]
  cards: BriefCard[]
  /** The text of the ticket's What to build section. */
  whatToBuild: string
  /** The acceptance criteria, in order, without their bullets. */
  criteria: string[]
  /** Every decided card in the dependency closure of the cited cards, the cited ones first. The grader judges the diff against each (#pipe-grader). */
  closure: BriefCard[]
  /** The make targets that decide the ticket. */
  checks: string[]
  /** Every decided card by id and title, so that a pass can see what the map holds before it decides (#build-missing-decision). */
  index: { id: string; title: string }[]
  /** The version of each cited card in the decision log now: the position of its latest change that counts (#plan-ticket-watch). A step records it (#val-heldout-fresh). */
  versions: Record<string, number>
}

/** One line of a run review's report: a card, its theme, one sentence and what the review did (#build-run-review). */
export interface ReviewReportEntry {
  group: string
  card: string
  sentence: string
  change: string
}

/** What the Build control of a decided card, or of a plan card, offers: Build, or Resume while the subtree has unfinished tickets. The map card and the plan card draw the same offer (#ui-build-resume). */
export interface BuildOffer {
  subtree: string
  action: 'build' | 'resume'
  /** Why the control is grey, in words that name what blocks it. Null when a press works. */
  reason: string | null
  /** The open or proto cards that keep a Build from starting (#ui-build-button). */
  cards: string[]
  /** The run or plan in progress on the subtree or an ancestor, with the plan card that shows it (#build-run-guard). */
  blockedBy: { run: string; subtree: string; plan: string } | null
  /** The plan card of this subtree while its process lives: the root card shows a planning marker that links to it (#ui-board-plan). */
  planning: string | null
}

/** What the drawer of a plan card shows beyond the board: the tail of the live log of the final held-out run, and the digest of the run (#ui-board-plan). */
export interface PlanDetail {
  id: string
  finalLog: string[]
  digest: string
}

/** One board event of the loop, as the worker sends it: the type and its fields. The core adds the time and the actor. */
export interface LoopEvent {
  type: string
  [field: string]: unknown
}

/** The answer of a write: the lines to print. */
export interface WriteResult {
  lines: string[]
}

/** One card made from a decision that a build of a ticket recorded, and where it stands in the map (#ui-board-drawer). `recorded` means the run has not ended, so no card exists yet. */
export interface TicketDecision {
  id: string
  rule: string
  state: 'recorded' | 'proposal' | 'accepted' | 'gone'
}

/** One step of a build as the drawer draws it. The check output and the findings of a judge ride along on the steps that have them (#ui-board-pipeline). */
export interface DrawerStep {
  id: string
  kind: string
  label: string
  parent?: string
  /** The pass number the started event carried. A step with none is placed by the drawer (#ui-board-pass-number). */
  pass?: number
  startedAt: string
  endedAt?: string
  wallMs?: number
  result?: string
  gate?: string
  cause?: string
  /** The end of a check's output, kept for a red check. */
  output?: string
  /** The findings of a reviewer or visual judge, one line each. */
  findings?: string[]
}

/** One build of a ticket: the build step's own end, its steps in the order they started, and the grade of each pass. */
export interface DrawerBuild {
  /** The number of the build among the ticket's builds, from 1. */
  n: number
  startedAt: string
  endedAt?: string
  result?: string
  gate?: string
  cause?: string
  steps: DrawerStep[]
  grades: { pass: number; lines: GradeLine[]; missing: string[] }[]
}

/** What the drawer of a ticket shows beyond the board: the brief read from the ticket file, the tail of the live session log, and the cards its builds made or followed. */
export interface TicketDetail {
  id: string
  /** The ticket file's brief, or null when the subtree's ticket folder holds no file for it. */
  brief: { whatToBuild: string; criteria: string[]; cites: string[]; touches: string[]; checks: string[] } | null
  /** The last lines of the open session's log, oldest first. Empty unless a session of the ticket is open. */
  log: string[]
  /** The decisions its builds recorded, and the cards that a record of no new decision named. A ticket no build started has no section. */
  decisions: { started: boolean; cards: TicketDecision[]; followed: string[] }
  /** When the ticket last moved, and every build of the ticket with its steps, oldest first (#ui-board-status, #ui-board-pipeline). */
  since: string
  builds: DrawerBuild[]
}

/** A link of a card as `show` prints it. A held link has a ghost at one end. */
export interface ShownLink extends Link {
  held: boolean
  /** The rollup of the child on an incoming refines link from a real card. */
  rollup?: Rollup
}

/** The marks of one card, each with its trace (#map-trace). */
export interface ShownMarks {
  stale: StaleTrace[]
  paused: PausedTrace[]
  postponed: boolean
}

type Write<R> = { request: R & WhoCalls; response: WriteResult }

/** Every operation of the core interface: one HTTP call with a JSON body and a JSON answer. */
export interface Operations {
  'core.info': { request: Record<string, never>; response: { folder: string; root: string; pid: number } }
  /** Every real node in map order, with no body. The header and the pages read it with each view. */
  'map.index': { request: Record<string, never>; response: { nodes: IndexNode[] } }
  /** One card with its links and proof. With no id, the first real card that refines no other. */
  'map.show': {
    request: { id?: string }
    response: {
      card: Card
      links: ShownLink[]
      warnings: SetAside[]
      waitsOn: string[]
      marks: ShownMarks
      proof: Proof
      /** The counts over the card's refines subtree. A ghost has none. */
      rollup: Rollup | null
    }
  }
  /** The real cards that hold every term, most hits first. With no term, the decided cards. */
  'map.search': { request: { terms?: string[]; statuses?: CardStatus[]; under?: string }; response: { matches: Match[]; warnings: SetAside[] } }
  /** The real cards an agent can work on now, in the subtree of one card or of every tree: open or proto, carrying no mark. */
  'map.find': { request: { id?: string }; response: { cards: { id: string; title: string; status: CardStatus }[]; warnings: SetAside[] } }
  'map.add': Write<AddRequest>
  'map.link': Write<LinkRequest>
  'map.unlink': Write<UnlinkRequest>
  'map.move': Write<MoveRequest>
  'map.retitle': Write<RetitleRequest>
  'map.edit': Write<EditRequest>
  'map.status': Write<StatusRequest>
  'map.reopen': Write<ReopenRequest>
  'map.rederive': Write<RederiveRequest>
  /** The marked cards in fix order, then each waiting card, for the whole map or for one card and its subtree. */
  'map.stale': { request: { id?: string }; response: { entries: MarkEntry[] } }
  'map.kill': Write<KillRequest>
  'map.kill-state': Write<KillStateRequest>
  /** Stages one pending change of words, who decides or a link reason on a real card. The accept commits it. */
  'map.propose': Write<ProposeRequest>
  'map.accept': Write<{ id: string }>
  'map.discard': Write<{ id: string }>
  /** The person's removal applies at once. An agent's removal waits as a pending change on the card. */
  'map.remove': Write<RemoveRequest>
  'map.restore': Write<{ id: string }>
  'map.removed': { request: Record<string, never>; response: { removals: RemovedEntry[] } }
  /** One note on the thread of a node that is in the map, a ghost included. */
  'map.say': Write<{ id: string; text: string }>
  /** The notes of every thread, oldest first, from a log position, cut to a count. */
  'map.inbox': { request: { since?: number; count?: number }; response: { notes: Note[] } }
  /** Quotes exact words of a conversation as an excerpt that the citing card cites. Nothing is written unless the words occur once. */
  'map.quote': Write<{ card: string; conversation: string; text: string }>
  'board.list': { request: Record<string, never>; response: BoardView }
  /** An agent's move: only to blocked or ready, with a reason. The actor is recorded on the event. */
  'board.move': { request: { id: string; to: string; reason: string; actor: string }; response: { ticket: Ticket } }
  'board.archive': { request: { id: string; reason: string; actor: string }; response: { ticket: Ticket; from: Column } }
  /** The ticket is a full id, or the number after the slash when exactly one archived ticket ends in it. */
  'board.restore': { request: { id: string; reason: string; actor: string }; response: { ticket: Ticket } }
  /**
   * Puts the ticket folder of a subtree on the board, or with `ticket` only that one ticket file. The answer holds the lines to print,
   * and whether a check failed, which the command line turns into its exit code.
   */
  'board.place': {
    request: { subtree: string; ticket?: string; plan?: string; actor: string }
    response: { lines: string[]; placed: { id: string; column: Column }[]; failed: boolean }
  }
  /**
   * A builder names the cause of its ticket's last failure, with its reason: a builder error, a wrong test, a spec gap with its question, a false finding with each grader line it disputes (as `<line> — <reason>`),
   * or a conflict. Check infrastructure and flaky are refused: the check run sets them. The loop reads the record and never makes a pass free for it (#build-dispute-builder-names-cause-last).
   */
  'board.cause': {
    request: { id: string; cause: string; reason: string; question?: string; lines?: string[]; actor: string }
    response: { ticket: Ticket }
  }
  /** The person's reorder of a ready ticket: it goes before another ready ticket, or to the end of the order. The actor `you` names the person. */
  'board.reorder': { request: { id: string; before?: string; actor: string }; response: { ticket: Ticket } }
  /** The person's trigger of a ready ticket inside an active run: the ticket moves to building and the run's loop starts it through its queue. Outside a run it is refused. */
  'board.trigger': { request: { id: string; actor: string }; response: { ticket: Ticket } }
  /** The drawer of one ticket: its brief, its live log and its decisions. */
  'board.ticket': { request: { id: string }; response: TicketDetail }
  /** The drawer of one plan card: the live log of its final held-out run, and the digest of its run. */
  'plan.detail': { request: { id: string }; response: PlanDetail }
  /** What the Build control of a decided card offers now. A card that is not a real decided card is refused. */
  'plan.offer': { request: { subtree: string }; response: BuildOffer }
  /**
   * The press of Build: starts one detached process that places the subtree's ticket folder, runs the merge loop over the placed tickets and records the plan
   * in the board log (#ui-build-button). The core answers once the process has written the plan's start. Refused while the control is grey (#build-run-guard).
   */
  'plan.build': { request: { subtree: string; actor: string }; response: { plan: string; run: string; lines: string[] } }
  /** The confirmed stop of a plan card: a termination signal to the process group of the subtree's live plan or run process (#ui-board-plan-stop). Refused when no process lives. */
  'plan.stop': { request: { plan: string; actor: string }; response: { plan: string; lines: string[] } }
  'board.target': { request: Record<string, never>; response: { target: string | null } }
  'board.set-target': { request: { path: string; actor: string }; response: { target: string } }
  /** The pipeline log folded: each step with its start, end and measures, the stamps, and the lines set aside. */
  'pipeline.read': { request: Record<string, never>; response: PipelineView }
  /** Writes a started event. The events of one run or build share a run id. The answer holds the log position after the event. */
  'pipeline.start': {
    request: { run: string; step: string; kind: string; label?: string; parent?: string; pass?: number; actor: string }
    response: { position: number }
  }
  /**
   * Writes an ended event. A `detail` is the step's full transcript or check output: the core keeps it in its own file beside the log
   * and the event names the file. A check's event keeps only its exit code and time.
   */
  'pipeline.end': {
    request: {
      run: string
      step: string
      wallMs: number
      result: string
      cost?: Cost
      gate?: string
      cause?: string
      exitCode?: number
      detail?: { kind: 'transcript' | 'check'; text: string }
      actor: string
    }
    response: { position: number; detail: string | null }
  }
  /** Replaces the cost of an ended step. The first cost stays in the log, and the fold takes the latest. */
  'pipeline.correct-cost': { request: { run: string; step: string; cost: Cost; actor: string }; response: { position: number } }
  /** Records which pipeline code runs a run: the commit of werk's own repository and, with uncommitted changes, a hash of them kept as a patch. */
  'pipeline.stamp': { request: { run: string; actor: string }; response: Stamp }
  /**
   * Starts the merge loop over the placed tickets of a subtree, or resumes it. The core starts the pipeline worker through a runner and answers once the worker
   * has written the run's start. A run can start with a budget in dollars, which a resume keeps (#build-run-budget). A run in progress on the subtree or an ancestor refuses it, and so does a project with no target.
   */
  'run.start': { request: { subtree: string; actor: string; budget?: number }; response: { run: string; resumed: boolean; lines: string[] } }
  /** Stops the loop of a run: its building and merging tickets move back to ready. The run stays open, and a start resumes it. */
  'run.stop': { request: { run: string; actor: string }; response: { run: string; lines: string[] } }
  /** The worker's one way to write the loop's events to the board: a run start or stop, a build, a pass, a session, or a move that a loop makes. */
  'run.record': { request: { run: string; event: LoopEvent; actor: string }; response: { recorded: true } }
  /** The brief of one ticket for a builder pass. */
  'run.brief': { request: { ticket: string }; response: RunBrief }
  /**
   * Ends a run that has nothing more to build or merge: the core builds the digest, writes the end, and G2 opens on it. The review's report, when the run had
   * a review, goes into the digest as thematic groups, and the core adds the review's own writes from the log. An accept that carried the review's session tag drops the report.
   */
  'run.end': { request: { run: string; actor: string; review?: ReviewReportEntry[] }; response: { run: string; digest: string } }
  /**
   * Turns every decision of the run into a proposed card that is already decided, once, and answers the cards the run proposed: those cards and every card that an agent of
   * the run proposed. The review reads them (#build-decision-card, #build-run-review).
   */
  'run.propose-decisions': {
    request: { run: string; actor: string }
    response: { cards: { id: string; title: string; why: string; parent: string }[] }
  }
  /** Whether an accept that carries the session tag of the run's review is in the log. The program ends the review then (#build-run-review). */
  'run.review-accepted': { request: { run: string }; response: { accepted: boolean } }
  /** Records one decision that a builder made for a choice no card gives, on the board, for the ticket it names (#agents-cli-decide). */
  'run.decide': {
    request: {
      ticket: string
      question: string
      options: string[]
      chosen: string
      rule: string
      why: string
      review: string
      cards: string[]
      basis: string[]
      unchallenged?: string
      actor?: string
      session?: string
    }
    response: WriteResult
  }
  /** Closes a card obligation with the record of no new decision, naming the decided cards the pass followed (#agents-cli-followed). */
  'run.followed': { request: { obligation: string; cards: string[]; actor?: string; session?: string }; response: WriteResult }
  /** Reads G2 of a run, or with `approve` passes it. Only the person approves: the call must carry the person as the actor and no builder session tag. */
  'run.gate': {
    request: { run: string; approve?: boolean; actor?: string; session?: string }
    response: { run: string; gate: string; digest: string; lines: string[] }
  }
  /** Files the follow-up ticket of a red check at a merge: a ticket file in the subtree of the merged ticket, put on the board. */
  'run.follow-up': {
    request: { run: string; ticket: string; checks: { name: string; tail: string }[]; actor: string }
    response: { id: string }
  }
  /** Files the follow-up ticket of the small grader gaps that a ticket merged with at its last counted pass: it waits on the board until the ticket is done (#build-grade-defer). */
  'run.gap-follow-up': {
    request: { run: string; ticket: string; gaps: { item: string; gap: string }[]; checks: string[]; actor: string }
    response: { id: string }
  }
  /** Sends the person's message, with the card they have open and a short plain turn name, to the agent of a conversation. It returns once the agent has it; the server names the turn when none is given. */
  'chat.send': {
    request: { message: string; card?: string; conversation?: string; turn?: string; images?: SentImage[]; via?: 'next-button' | 'map' }
    response: { conversation: string; turn: string }
  }
  /** The slash commands that the most recent agent of a conversation named when it started, without the slash. A read, so it needs no token (#chat-command-source). */
  'chat.commands': { request: { conversation?: string }; response: { conversation: string; commands: string[] } }
  /** A conversation as it is now: its messages in order from the last clear, the turns that have not ended, the death of its agent, and its settings, so a page can draw the thread, the selectors and the pie. */
  'chat.read': {
    request: { conversation?: string }
    response: {
      conversation: string
      messages: ChatLine[]
      turns: OpenTurn[]
      dead: { error: string } | null
      background: number
      settings: ChatSettings
    }
  }
  /** Switches the model of a conversation: the pair of model and advisor must be one of the two choices. The agent restarts on the same session, and the effort goes back to the new model's start. Refused while a turn is open. */
  'chat.model': {
    request: { conversation?: string; model: string; advisor: string | null }
    response: { conversation: string; settings: ChatSettings }
  }
  /** Changes the effort of a conversation. The agent restarts on the same session. Refused while a turn is open. */
  'chat.effort': { request: { conversation?: string; effort: string }; response: { conversation: string; settings: ChatSettings } }
  /** Clears the context of a conversation: the stored session goes, and the chat log keeps every line but is read only from the position that the clear saves. Refused while a turn is open. */
  'chat.clear': { request: { conversation?: string }; response: { conversation: string; settings: ChatSettings } }
  /** Every conversation with its session, turn count and last activity. */
  'chat.convos': { request: Record<string, never>; response: { convos: ConvoSummary[] } }
  /** The conversation that a session id, a card id, a name or a session prefix names, with its messages. */
  'chat.recall': { request: { reference: string }; response: { convo: ConvoSummary; messages: ChatLine[] } }
  /** Stops the turn that the agent of a conversation works on. The turn ends with its own end line. `stopped` is false when no turn was running. */
  'chat.interrupt': { request: { conversation?: string }; response: { conversation: string; stopped: boolean } }
  /** Every question that waits for the person, so a page that opens later shows them. */
  'chat.asks': { request: Record<string, never>; response: { asks: OpenAsk[] } }
  /** Answers one open question. A question that is closed already is refused. Answers go with the decision answer only. */
  'chat.answer': { request: { id: string; decision: AskDecision; answers?: QuestionAnswer[] }; response: { id: string; decision: AskDecision } }
}

export type OperationName = keyof Operations
export type Request<K extends OperationName> = Operations[K]['request']
export type Response<K extends OperationName> = Operations[K]['response']

/** The answer of every call: the result, or an error with a short code that a client can switch on. */
export type Envelope<T> = { ok: true; result: T } | { ok: false; error: string; code: string }

/** The operations that only read. Every other operation changes state or starts an agent, so it needs the server's token. */
export const READ_ONLY_OPERATIONS: readonly OperationName[] = [
  'core.info',
  'map.index',
  'map.show',
  'map.search',
  'map.find',
  'map.removed',
  'map.stale',
  'map.inbox',
  'board.list',
  'board.ticket',
  'board.target',
  'plan.detail',
  'plan.offer',
  'run.brief',
  'run.review-accepted',
  'pipeline.read',
  'chat.read',
  'chat.commands',
  'chat.convos',
  'chat.recall',
  'chat.asks',
]

/** The request header that carries the server's token, and the name of the meta tag that the served page holds it in. */
export const TOKEN_HEADER = 'x-werk-token'
export const TOKEN_META = 'werk-token'

/** Whether a request must carry the token: any request that is not a read, and an operation that is not known to be one. */
export function needsToken(method: string, path: string): boolean {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false
  const name = method === 'POST' ? operationOf(path) : undefined
  return !(name !== undefined && (READ_ONLY_OPERATIONS as readonly string[]).includes(name))
}

/** The token that a served page holds in its meta tag, or undefined when the page holds none. */
export function tokenFromPage(html: string): string | undefined {
  return new RegExp(`<meta name="${TOKEN_META}" content="([A-Za-z0-9]+)"`).exec(html)?.[1]
}

export const EVENTS_PATH = '/api/events'

/** Where a page uploads an image as raw bytes (a write, so it carries the token), and where it reads a stored one by its plain name (#chat-images). */
export const ATTACHMENTS_PATH = '/api/attachments'

export const operationPath = (name: string) => `/api/${name}`

/** The operation a path names, or undefined when the path is not an operation path. */
export function operationOf(path: string): string | undefined {
  if (!path.startsWith('/api/') || path === EVENTS_PATH) return undefined
  const name = path.slice('/api/'.length)
  return /^[a-z][a-z.-]*$/.test(name) ? name : undefined
}

export const ok = <T>(result: T): Envelope<T> => ({ ok: true, result })
export const fail = (error: string, code = 'failed'): Envelope<never> => ({ ok: false, error, code })

/** An error that an operation raises on purpose. Its message and code reach the client. */
export class OperationError extends Error {
  constructor(
    message: string,
    readonly code: string = 'failed',
  ) {
    super(message)
  }
}
