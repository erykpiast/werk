// The boxes of one pass: its steps in columns joined by lines. Steps that overlap in time share a column
// and later steps go right, so the columns come from the recorded steps and a new pipeline layout draws
// with no change to the view. A step the pass never reached is dashed, taken from an earlier pass of the
// same build. See #ui-board-pipeline. Pure: steps in, columns out.
import type { PassStep } from "./pass-tabs";

export type BoxState = "running" | "passed" | "failed" | "pending";

export type Box = {
  /** The step id that the detail read asks for; absent on a dashed box, which no step recorded in this pass. */
  stepId?: string;
  name: string;
  state: BoxState;
  wallMs?: number;
  dashed: boolean;
};

export type BoxColumn = Box[];

const PASSED = ["green", "ok"];
const FAILED = ["red", "failed"];

/** A step's state from its result; a step with no result yet is running. */
export function boxState(result: string | undefined): BoxState {
  if (result === undefined) return "running";
  if (PASSED.includes(result)) return "passed";
  return FAILED.includes(result) ? "failed" : "pending";
}

/** The time a step ended: its end, else its start plus its wall time, else never (still running). */
function endOf(step: PassStep): number {
  const start = Date.parse(step.startedAt);
  if (step.endedAt !== undefined) return Date.parse(step.endedAt);
  return step.wallMs === undefined ? Number.POSITIVE_INFINITY : start + step.wallMs;
}

/** Groups steps into columns: a step that starts before the column's latest end joins that column. */
function columnsOf(steps: PassStep[]): PassStep[][] {
  const sorted = [...steps].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const columns: PassStep[][] = [];
  let end = Number.NEGATIVE_INFINITY;
  for (const step of sorted) {
    if (columns.length > 0 && Date.parse(step.startedAt) < end) {
      columns[columns.length - 1]?.push(step);
      end = Math.max(end, endOf(step));
    } else {
      columns.push([step]);
      end = endOf(step);
    }
  }
  return columns;
}

/**
 * The columns of a pass. `earlier` holds the steps of the same build's earlier passes, newest first;
 * each step name the pass lacks is drawn dashed to the right, the way the newest earlier pass ran it.
 */
export function layoutBoxes(steps: PassStep[], earlier: PassStep[][]): BoxColumn[] {
  const seen = new Set(steps.map((s) => s.step));
  const unreached: PassStep[][] = [];
  for (const pass of earlier) {
    const missing = pass.filter((s) => !seen.has(s.step));
    for (const s of missing) seen.add(s.step);
    if (missing.length > 0) unreached.push(missing);
  }
  const real = columnsOf(steps).map((column) =>
    column.map(
      (s): Box => ({
        stepId: s.stepId,
        name: s.step,
        state: boxState(s.result),
        ...(s.wallMs === undefined ? {} : { wallMs: s.wallMs }),
        dashed: false,
      }),
    ),
  );
  // Each earlier pass keeps its own order; an older pass adds only what a newer one lacked.
  const dashed = unreached.flatMap((missing) =>
    columnsOf(missing).map((column) =>
      column.map((s): Box => ({ name: s.step, state: "pending", dashed: true })),
    ),
  );
  return [...real, ...dashed];
}

/** A wall time as the box shows it: milliseconds under a second, seconds under a minute, then minutes. */
export function wallText(ms: number | undefined): string {
  if (ms === undefined) return "";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} min ${Math.round(seconds - minutes * 60)} s`;
}
