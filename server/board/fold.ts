// The fold core of the board log. See #pipe-board-log.
// It holds no list of event types: each type module registers its own fold rule and write check.
// A line of a type it does not know is passed over; a line that breaks a rule is set aside.
import { type Event, parseLine, type SetAside } from "../map/fold";
import type { Gate } from "../pipeline/gate";
import type { Column } from "./ticket-moves";

/** One ticket as the board log folds it. The ticket's text stays in its file. */
export type BoardTicket = {
  id: string;
  title: string;
  /** Ids of the tickets that block it. A ticket that is not done, or not on the board, is open. */
  blockedBy: string[];
  /** The plan that placed the ticket, or the latest plan that replanned it. See #ui-board-plan. */
  plan?: string;
  /** The ticket whose build filed this one as a follow-up. See #build-grade-defer. */
  source?: string;
  /** The version of each card the ticket cites, as of the plan that last wrote it. */
  cards?: Record<string, number>;
  column: Column;
  /** The cited cards that changed since the plan, with the kind of change; set while the ticket is marked. */
  marked?: Record<string, string>;
  /** Why the ticket is in its column; empty when no move gave one. */
  reason: string;
  archived: boolean;
  /** Who archived the ticket and why, from the latest archive; absent unless the ticket is archived. */
  archive?: { actor: string; reason: string };
  /** How many pass records the board held when a person last gave the ticket the full cap again. */
  capResetAt?: number;
  /** Set when the ticket's builds first crossed the money line. See #build-budget-money. */
  overBudget?: { build: string; spent: number; line: number };
  /** When the board event that put the ticket in its column was written; absent when it carried no time. */
  since?: string;
  /** The commit that its merge made on the main line. See #build-merge. */
  mergeCommit?: string;
  /** Position among the tickets, lowest first. */
  rank: number;
};

/** The folded board. Every event type adds the facts it defines. */
export type BoardState = {
  /** The project's target repository, an absolute path. The latest record wins. */
  target?: string;
  /** Every builder session that started, by id. See #pipe-builder-running. */
  sessions?: Record<string, { pid: number; log: string; ended: boolean; ticket?: string }>;
  /** Every build by id, with its ticket, retry cap, passes and end. See #build-ticket. */
  builds?: Record<string, BoardBuild>;
  /** Every run of the merge loop by id, with its subtree, its process and its end. See #build-merge. */
  runs?: Record<string, BoardRun>;
  /** Every pass record of every build, in the order recorded. See #build-failure-record. */
  passLog?: BoardPass[];
  /** Every builder decision of the run, in the order recorded. See #build-agent-decisions. */
  decisions?: BoardDecision[];
  /** Every cause a builder named for the last failure of a build. See #build-dispute. */
  causes?: BoardCause[];
  /** Every ruling of the arbiter on a disputed finding. See #build-dispute. */
  rulings?: BoardRuling[];
  /** Every question the arbiter could not rank, kept for the digest. See #build-arbiter. */
  questions?: BoardQuestion[];
  /** Every held-out run on a candidate, with every step's state. See #val-heldout-own. */
  heldOut?: BoardHeldOut[];
  /** Every gate that a run opened, with the digest it opened on. See #build-run-digest. */
  gates?: BoardGate[];
  /** Every plan by id, in the order its subtree was first planned. See #ui-board-plan. */
  plans?: Record<string, BoardPlan>;
  /** Every ticket by id, in the order they were planned. */
  tickets: Map<string, BoardTicket>;
};

/** One section of a run digest: a plain title and its lines. */
export type DigestSection = { title: string; lines: string[] };

/** A gate that a run opened for the person, on the digest of the run. */
export type BoardGate = {
  gate: string;
  run: string;
  subtree: string;
  /** The tip of the main line the gate belongs to. */
  commit: string;
  sections: DigestSection[];
};

/** One plan of a subtree: the process that holds it, the step it reached and how it ended. */
export type BoardPlan = {
  subtree: string;
  pid: number;
  /** How many runs the board held when the plan started; a later run supersedes a failed plan. */
  runsBefore: number;
  step?: string;
  ended?: string;
  reason?: string;
};

/** One run of the merge loop: the process that holds it, and how it ended. Absent while it runs. */
export type BoardRun = {
  subtree: string;
  pid: number;
  /** The plan whose process started the run, when a plan call ran it. See #ui-build-button. */
  plan?: string;
  ended?: string;
  /** Why it ended, as the end recorded it. */
  reason?: string;
};

/** One recorded pass as the cap counter reads it. */
export type BoardPass = {
  ticket: string;
  build: string;
  pass: number;
  result: string;
  /** The failure class of a red pass: its cause. */
  class?: string;
  /** The gate that failed a red pass. See #ms-fail. */
  gate?: Gate;
  /** What stopped a pass that no verdict ended; such a pass is no evidence about its ticket. */
  stoppedBy?: string;
  fingerprint?: { tree: string; red: string[] };
  /** The red tests of a check that were red on the base commit too, so the check counted green. */
  masked?: string[];
  /** The cause the builder named; kept, never read. */
  hint?: string;
  /** The grade and the review of the pass, kept for the click on a box. See #ui-board-pipeline. */
  grade?: BoardGrade;
  review?: { findings: BoardFinding[] };
  at?: string;
};

/** The cause a builder named for the last failure: a false finding or a gap in the spec. */
export type BoardCause = {
  ticket: string;
  build: string;
  cause: string;
  reason: string;
  /** The grade lines the cause is about; empty means every line that failed. */
  lines: string[];
};

/** The arbiter's ruling on one grade line the builder disputed. */
export type BoardRuling = {
  ticket: string;
  build: string;
  line: string;
  ruling: "waive" | "uphold";
  reason: string;
};

/** One held-out run on a candidate: the state of each step. */
export type BoardHeldOut = {
  ticket: string;
  build: string;
  pass: number;
  steps: { step: string; result: "green" | "red" | "not-run"; reason?: string; left?: string }[];
  at?: string;
};

/** A question that no option could answer; the build ended on it. */
export type BoardQuestion = {
  ticket: string;
  build: string;
  question: string;
  options: { label: string; why?: string }[];
  reason: string;
};

/** One decision a builder recorded: its id is the ticket and a number, such as `app/1 d2`. */
export type BoardDecision = {
  id: string;
  ticket: string;
  build?: string;
  question: string;
  options: { label: string; why?: string }[];
  /** The place of the chosen option in the list. */
  chosen: number;
  rule: string;
  why: string;
  review: string;
  /** The card the decision refines. */
  refines: string;
  /** The other cards it rests on, each with what the choice takes from it. */
  basis: { card: string; why: string }[];
  /** The builder's statement that it weighed no other option; required when only one option is listed. */
  unchallenged?: string;
  /** The card it became when its run ended. Absent until then. */
  card?: string;
};

/** One build of one ticket as the board log folds it. */
export type BoardBuild = {
  ticket: string;
  pid: number;
  cap: number;
  /** The number of passes recorded so far. */
  passes: number;
  /** How the build ended: green, capped, broken, archived or died. Absent while it runs. */
  ended?: string;
  /** Why the build ended; absent while it runs. */
  reason?: string;
  /** When the end was written; absent while it runs, and for an end that carried no time. */
  endedAt?: string;
  /** The latest grade of the build, kept from the pass that got it. See #build-findings-ledger. */
  grade?: BoardGrade;
};

/** One line of a grade: its score, its gap and whether it passed. */
export type BoardGradeLine = {
  id: string;
  label: string;
  score: number;
  gap: string;
  pass: boolean;
  /** Set when the grader flagged the line as a regression. */
  regression?: boolean;
  /** Set when the gap needs a decision: the question and the answers the grader sees. */
  decision?: GapDecision;
};

/** A gap that needs a decision: the question and the options, one of them perhaps recommended. */
export type GapDecision = {
  question: string;
  options: { label: string; why?: string; recommended?: boolean }[];
};

/** The grade of one pass: the lines that got a verdict, and the ids that got none. */
export type BoardGrade = {
  lines: BoardGradeLine[];
  /** The lines still without a verdict after the second ask; they are left out of the grade. */
  missing: string[];
  /** The choices that no named card gives, as advice. They fail nothing. */
  advice: string[];
};

/** One finding of a review. The severity is kept as the reviewer wrote it. See #pipe-review-severity. */
export type BoardFinding = {
  area: string;
  severity: string;
  file: string;
  line?: number;
  impact: string;
  fix: string;
};

export type BoardEventType = {
  type: string;
  /** Returns the rule that the event breaks against the board, or undefined when it holds. */
  check: (board: BoardState, event: Event) => string | undefined;
  /** Extra rules for a new write only. A line already in the log is folded without them. */
  checkWrite?: (board: BoardState, event: Event) => string | undefined;
  apply: (board: BoardState, event: Event) => void;
};

export type BoardFolded = { board: BoardState; setAside: SetAside[] };

const eventTypes = new Map<string, BoardEventType>();

/** A second registration of a type replaces the first. */
export function registerBoardEventType(eventType: BoardEventType): void {
  eventTypes.set(eventType.type, eventType);
}

export function clearBoardEventTypes(): void {
  eventTypes.clear();
}

export function emptyBoard(): BoardState {
  return { tickets: new Map() };
}

/** Folds the whole log from its first line. */
export function foldBoard(text: string): BoardFolded {
  const board = emptyBoard();
  const setAside: SetAside[] = [];
  for (const [index, raw] of text.split("\n").entries()) {
    if (raw.trim() === "") continue;
    const event = parseLine(raw);
    if (typeof event === "string") {
      setAside.push({ line: index + 1, rule: event });
      continue;
    }
    const eventType = eventTypes.get(event.type);
    if (!eventType) continue;
    const rule = eventType.check(board, event);
    if (rule !== undefined) setAside.push({ line: index + 1, rule });
    else eventType.apply(board, event);
  }
  return { board, setAside };
}

/** The log lines to append for events that all pass in order against the folded log, or the refusal. */
export function planBoardWrite(
  logText: string,
  events: Event[],
): { ok: true; lines: string[] } | { ok: false; rule: string } {
  const { board } = foldBoard(logText);
  for (const [index, event] of events.entries()) {
    const eventType = eventTypes.get(event.type);
    const rule = eventType
      ? (eventType.check(board, event) ?? eventType.checkWrite?.(board, event))
      : `unknown event type ${JSON.stringify(event.type)}`;
    if (rule !== undefined) {
      const where = events.length > 1 ? `event ${index + 1} of ${events.length}: ` : "";
      return { ok: false, rule: `${where}${rule}` };
    }
    (eventType as BoardEventType).apply(board, event);
  }
  return { ok: true, lines: events.map((event) => JSON.stringify(event)) };
}
