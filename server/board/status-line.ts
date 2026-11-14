// The status line of a ticket: two lines and a colour role that say what the ticket does now, and why
// it waits or failed. See #ui-board-status and #ms-fail. Pure: the facts of the ticket read in, text out.
import type { Gate } from "../pipeline/gate";
import type { Column } from "./ticket-moves";

/** The colour role of the line: one per state, and the neutral role for ready and merging. */
export type StatusRole = "building" | "failed" | "blocked" | "done" | "neutral";

/** One failed pass of the latest build, named by its label such as `1 - 2`. */
export type FailedPass = { label: string; gate?: Gate; class?: string };

/** What the ticket read carries for the line. */
export type StatusFacts = {
  /** When the board event that moved the ticket into its column was written. */
  since?: string;
  /** The latest build of the ticket: its number among its builds, and how it ended. */
  build?: { number: number; ended?: string; endedAt?: string };
  /** The label of the pass that runs now; present only while the ticket builds. */
  livePass?: string;
  /** The stage that the live pass is in now: implement, check, grade or review; absent when unknown. */
  stage?: string;
  /** The failed passes of the latest build, oldest first; a pass that an archive stopped is no failure. */
  failures: FailedPass[];
  /** The commit that the ticket's merge made. */
  mergeCommit?: string;
};

export type StatusInput = StatusFacts & {
  column: Column;
  running: boolean;
  reason: string;
  blockers: { id: string; column?: Column }[];
};

export type StatusLine = { role: StatusRole; first: string; second: string };

/** The ends of a build that make its ticket failed. A ticket stays in its column. */
const FAILED_ENDS = ["capped", "broken", "stuck"];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long a span is, in one short unit. */
export function formatSpan(ms: number): string {
  if (ms < MINUTE) return "under 1 min";
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)} h`;
  return `${Math.floor(ms / DAY)} d`;
}

/** How long the ticket has been in its state; absent when no time was written or it is unreadable. */
export function stateTime(since: string | undefined, now: number): string | undefined {
  if (since === undefined) return undefined;
  const at = Date.parse(since);
  if (Number.isNaN(at)) return undefined;
  return formatSpan(Math.max(0, now - at));
}

/** The stage a pipeline step belongs to, or undefined for a step that is no stage of a pass. */
function stageOf(step: string): string | undefined {
  if (step.startsWith("check ")) return "check";
  const stages: Record<string, string> = {
    builder: "implement",
    grader: "grade",
    reviewer: "review",
  };
  return stages[step];
}

/** The stage that the running step of a build is in: the latest step of the build that has not ended. */
export function liveStage(
  steps: { run: string; step: string; startedAt: string; endedAt?: string }[],
  build: string,
): string | undefined {
  const open = steps
    .filter((s) => s.run === build && s.endedAt === undefined && stageOf(s.step) !== undefined)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
    .at(-1);
  return open === undefined ? undefined : stageOf(open.step);
}

/** The gate of a failed pass in the words of the first line. */
function gateText(gate: Gate | undefined): string {
  if (gate === undefined) return "no gate recorded";
  switch (gate.kind) {
    case "check":
      return `check ${gate.name} red`;
    case "grader":
      return `grader gap on #${gate.card}`;
    case "review":
      return `${gate.severity} review finding on ${gate.area}`;
    case "merge":
      return "merge conflict";
    case "silent":
      return "silent session";
    case "looping":
      return "looping session";
    case "broken":
      return "broken step";
  }
}

/** The gate of a failed pass in the short words of the second line. */
function gateShort(gate: Gate | undefined): string {
  if (gate === undefined) return "an unknown gate";
  switch (gate.kind) {
    case "check":
      return gate.issues === undefined
        ? gate.name
        : `${gate.name} with ${gate.issues} ${gate.issues === 1 ? "issue" : "issues"}`;
    case "grader":
      return `the grader on #${gate.card}`;
    case "review":
      return `the ${gate.area} review`;
    case "merge":
      return "the merge";
    case "silent":
    case "looping":
    case "broken":
      return `a ${gate.kind} step`;
  }
}

function failedLine(input: StatusInput, time: string | undefined): StatusLine {
  const last = input.failures.at(-1);
  const ago = time === undefined ? "" : ` Failed ${time} ago.`;
  if (last === undefined) {
    const ended = input.build?.ended ?? "failed";
    return {
      role: "failed",
      first: `Failed: the ticket ended ${ended}`,
      second: `No failed run of the loop was recorded.${ago}`,
    };
  }
  const earlier = input.failures.at(-2);
  const parts = [
    last.class === undefined ? undefined : `Cause: ${last.class}.`,
    earlier === undefined ? undefined : `${earlier.label} stopped at ${gateShort(earlier.gate)}.`,
  ].filter((part): part is string => part !== undefined);
  return {
    role: "failed",
    first: `Failed at ${last.label}: ${gateText(last.gate)}`,
    second: `${[...parts, ago.trim()].filter((part) => part !== "").join(" ")}`,
  };
}

function blockedLine(input: StatusInput, time: string | undefined): StatusLine {
  const open = input.blockers.filter((blocker) => blocker.column !== "done");
  const named = open.map((blocker) => `${blocker.id} (${blocker.column ?? "not on the board"})`);
  const stay = time === undefined ? "" : ` In blocked for ${time}.`;
  if (named.length > 0) {
    return {
      role: "blocked",
      first: `Blocked: waits on ${named.join(", ")}`,
      second: `${input.reason === "" ? "" : `${input.reason}.`}${stay}`.trim(),
    };
  }
  return {
    role: "blocked",
    first: `Blocked: ${input.reason === "" ? "no reason was recorded" : input.reason}`,
    second: `No blocker is open.${stay}`,
  };
}

function buildingLine(input: StatusInput, time: string | undefined): StatusLine {
  const stay = time === undefined ? "" : ` In building for ${time}.`;
  if (input.livePass === undefined) {
    return {
      role: "building",
      first: "Building: starting",
      second: `No session has started yet.${stay}`,
    };
  }
  if (input.running) {
    return {
      role: "building",
      first: `Building ${input.livePass}: ${input.stage ?? "implement"}`,
      second: `A builder session runs.${stay}`,
    };
  }
  return {
    role: "building",
    first: `Building ${input.livePass}: ${input.stage ?? "verdict"}`,
    second: `No builder session runs; the checks, the grader and the review judge the work.${stay}`,
  };
}

export function statusLine(input: StatusInput, now: number): StatusLine {
  const time = stateTime(input.since, now);
  if (input.column === "done") {
    const commit = input.mergeCommit?.slice(0, 7);
    return {
      role: "done",
      first: commit === undefined ? "Done: merged" : `Done: merged as ${commit}`,
      second: `Merged onto the main line.${time === undefined ? "" : ` Done ${time} ago.`}`,
    };
  }
  if (input.build?.ended !== undefined && FAILED_ENDS.includes(input.build.ended)) {
    return failedLine(input, time);
  }
  switch (input.column) {
    case "building":
      return buildingLine(input, time);
    case "blocked":
      return blockedLine(input, time);
    case "merging":
      return {
        role: "neutral",
        first: "Merging: waits for the merge queue",
        second: `The merge checks the ticket against the main line.${time === undefined ? "" : ` In merging for ${time}.`}`,
      };
    default:
      return {
        role: "neutral",
        first: "Ready: waits to be built",
        second: `No session has started.${time === undefined ? "" : ` In ready for ${time}.`}`,
      };
  }
}
