// One plan as its drawer draws it: the session logs of the two writers, the log of the final held-out
// run, the spec, the ticket list and how the plan ended. See #ui-board-plan.
// Pure: the folded board, the pipeline steps and the plan folder's files in, the detail out. The
// session logs are read through a function that the caller gives, so a log that cannot be read is a part
// of its own and not a failure of the whole read.
import type { Step } from "../pipeline/fold";
import { parseTicket, ticketNumber } from "../ticket/parse";
import type { BoardState } from "./fold";
import type { LogLine } from "./log-line";
import { type PlanCardState, planCard } from "./plan-card";
import { processAlive } from "./running";

/**
 * One log part of the drawer. not-started: no session of it exists. running: its session works.
 * ended: it ended, with the result the pipeline log gave. failed: its log could not be read.
 */
export type LogPart =
  | { state: "not-started" }
  | { state: "running" | "ended"; result?: string; lines: LogLine[] }
  | { state: "failed" };

export type PlanTicket = {
  /** The id of the ticket on the board; absent when the board holds no ticket of this file's number. */
  id?: string;
  number: number;
  title: string;
  /** The board column, absent with the id. */
  column?: string;
  archived: boolean;
};

export type PlanDetail = {
  subtree: string;
  /** The id of the latest plan; absent when tickets are on the board with no plan record. */
  plan?: string;
  state: PlanCardState;
  step?: string;
  /** The spec the plan folder holds; absent when it holds none. */
  spec?: string;
  tickets: PlanTicket[];
  /** How the plan ended and why; absent while it runs or when it left no end. */
  end?: { how: string; reason: string };
  specWriter: LogPart;
  ticketWriter: LogPart;
  /** The final held-out run's log: live while it works, kept after it. */
  finalCheck: LogPart;
};

export type PlanDetailInput = {
  board: BoardState;
  steps: Step[];
  subtree: string;
  /** The spec text of the subtree's plan folder, when it holds one. */
  spec?: string;
  /** The ticket files of the plan folder copy. */
  files: { name: string; text: string }[];
  /** The summarised lines of the session log of a pipeline step; may throw when the log cannot be read. */
  readLog: (stepId: string) => LogLine[];
  alive?: (pid: number) => boolean;
};

/** The final held-out run logs under the main line's commit, as a run id that starts with this. */
const MAIN_RUN_PREFIX = "main-";

/** The time a run began, read from its id, which ends with the start time in base 36. */
export function runStartedAt(runId: string): number | undefined {
  const tail = runId.slice(runId.lastIndexOf("-") + 1);
  if (!/^[0-9a-z]+$/.test(tail)) return undefined;
  const ms = Number.parseInt(tail, 36);
  return Number.isFinite(ms) ? ms : undefined;
}

function part(
  step: Step | undefined,
  stopped: boolean,
  readLog: PlanDetailInput["readLog"],
): LogPart {
  if (step === undefined) return { state: "not-started" };
  let lines: LogLine[];
  try {
    lines = readLog(step.stepId);
  } catch {
    return { state: "failed" };
  }
  if (step.endedAt !== undefined) {
    return { state: "ended", ...(step.result ? { result: step.result } : {}), lines };
  }
  // A step with no end under a stopped plan belongs to a process that is gone.
  return stopped
    ? { state: "ended", result: "no end was recorded", lines }
    : { state: "running", lines };
}

export function planDetail(input: PlanDetailInput): PlanDetail {
  const { board, steps, subtree, readLog } = input;
  const card = planCard(board, subtree, input.alive ?? processAlive);
  const stopped = card.state === "stopped";
  const planId = card.plan;
  const mine = planId === undefined ? [] : steps.filter((s) => s.run === planId);
  const latest = (name: string) => mine.findLast((s) => s.step === name);

  // The final held-out run belongs to the latest run of the subtree: its steps began after the run did.
  const runId = Object.entries(board.runs ?? {}).findLast(([, r]) => r.subtree === subtree)?.[0];
  const runStart = runId === undefined ? undefined : runStartedAt(runId);
  const final =
    runStart === undefined
      ? undefined
      : steps.findLast(
          (s) =>
            s.run.startsWith(MAIN_RUN_PREFIX) &&
            s.step === "binder" &&
            Date.parse(s.startedAt) >= runStart,
        );

  const prefix = `${subtree}/`;
  const onBoard = [...board.tickets.values()].filter((t) => t.id.startsWith(prefix));
  const tickets = input.files
    .flatMap((file) => {
      const number = ticketNumber(file.name);
      return number === undefined ? [] : [{ file, number }];
    })
    .sort((a, b) => a.number - b.number)
    .map(({ file, number }): PlanTicket => {
      const found = onBoard.find((t) => Number(t.id.slice(prefix.length)) === number);
      const title = parseTicket(file.name, file.text).header.title ?? file.name;
      return found
        ? { id: found.id, number, title, column: found.column, archived: found.archived }
        : { number, title, archived: false };
    });

  const plan = planId === undefined ? undefined : board.plans?.[planId];
  return {
    subtree,
    ...(planId === undefined ? {} : { plan: planId }),
    state: card.state,
    ...(card.step === undefined ? {} : { step: card.step }),
    ...(input.spec === undefined ? {} : { spec: input.spec }),
    tickets,
    ...(plan?.ended === undefined
      ? {}
      : { end: { how: plan.ended, reason: plan.reason ?? "no reason was recorded" } }),
    specWriter: part(latest("spec-writer"), stopped, readLog),
    ticketWriter: part(latest("ticket-writer"), stopped, readLog),
    finalCheck: part(final, stopped, readLog),
  };
}
