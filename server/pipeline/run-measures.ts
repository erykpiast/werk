// The measures of a run digest: pure folds of the pipeline log and the board log, printed as lines.
// See #build-arbiter-count, #build-main-red, #build-budget-money and #build-ticket-passes.
import type { BoardState } from "../board/fold";
import { median } from "./budget-line";
import { CAUSE_INFRA } from "./check-verdict";

/** The part of a pipeline step that the measures read. */
export type MeasureStep = {
  run: string;
  stepId: string;
  step: string;
  result?: string;
  cause?: string;
  startCause?: string;
};

export type ArbiterCounts = { gap: number; dispute: number };

/** The arbiter starts of the given builds, by cause. Absent `builds` counts every step. */
export function arbiterCounts(steps: MeasureStep[], builds?: ReadonlySet<string>): ArbiterCounts {
  const counts: ArbiterCounts = { gap: 0, dispute: 0 };
  for (const step of steps) {
    if (step.step !== "arbiter" || (builds && !builds.has(step.run))) continue;
    if (step.startCause === "gap") counts.gap++;
    else if (step.startCause === "dispute") counts.dispute++;
  }
  return counts;
}

export type MainLineCounts = {
  base: { red: number; total: number };
  heldOut: { red: number; total: number };
};

/** A step run id that names a main-line commit: every check on the main line is logged under it. */
const isMainRun = (run: string) => run.startsWith("main-");

/** Where a main-line check was seen: a base check (taken for a red candidate) or the final held-out run. */
function seenAt(step: MeasureStep): "base" | "heldOut" | undefined {
  if (!isMainRun(step.run)) return undefined;
  if (step.step.startsWith("main-line check ")) return "base";
  if (step.step.startsWith("check ") && step.stepId.includes("-heldout-")) return "heldOut";
  return undefined;
}

/**
 * The main-line checks, one entry per commit and check as the log holds them, and how many were red.
 * A check that could not run is counted in the total and never as red.
 */
export function mainLineCounts(steps: MeasureStep[]): MainLineCounts {
  const counts: MainLineCounts = {
    base: { red: 0, total: 0 },
    heldOut: { red: 0, total: 0 },
  };
  const seen = new Set<string>();
  for (const step of steps) {
    const where = seenAt(step);
    if (where === undefined || step.result === undefined) continue;
    const key = JSON.stringify([step.run, step.stepId]);
    if (seen.has(key)) continue;
    seen.add(key);
    counts[where].total++;
    if (step.result === "red" && step.cause !== CAUSE_INFRA) counts[where].red++;
  }
  return counts;
}

export type MoneyCounts = { over: number; green: number };

/** The tickets flagged over the money line, and how many of them went green (are done). */
export function moneyCounts(tickets: { overBudget?: unknown; column: string }[]): MoneyCounts {
  const over = tickets.filter((t) => t.overBudget !== undefined);
  return { over: over.length, green: over.filter((t) => t.column === "done").length };
}

/** Finished tickets needed on each side of the comparison. */
export const TREND_WINDOW = 10;

export type PassesTrend = {
  finished: number;
  /** The median passes per story of the first tickets; absent with too few finished tickets. */
  base?: number;
  latest?: number;
  /** A rise of 20% or more. */
  flagged: boolean;
};

/**
 * The median builder passes per story of the last ten finished tickets against the first ten. A ticket
 * with no story counts as one. The comparison needs twenty finished tickets, so the two sides never share one.
 */
export function passesTrend(tickets: { passes: number; stories: number }[]): PassesTrend {
  const perStory = tickets.map((t) => t.passes / Math.max(1, t.stories));
  if (perStory.length < 2 * TREND_WINDOW) return { finished: perStory.length, flagged: false };
  const base = median(perStory.slice(0, TREND_WINDOW));
  const latest = median(perStory.slice(-TREND_WINDOW));
  return { finished: perStory.length, base, latest, flagged: base > 0 && latest * 5 >= base * 6 };
}

export type Measures = {
  arbiter: ArbiterCounts;
  mainLine: MainLineCounts;
  money: MoneyCounts;
  trend: PassesTrend;
};

const round = (n: number) => String(Math.round(n * 100) / 100);

/** The lines of the measures. Every count prints, also when it is zero. */
export function measureLines(m: Measures): string[] {
  const { arbiter, mainLine: main, money, trend } = m;
  const red = main.base.red + main.heldOut.red;
  const total = main.base.total + main.heldOut.total;
  const lines = [
    `arbiter: ${arbiter.gap + arbiter.dispute} starts (gap ${arbiter.gap}, dispute ${arbiter.dispute})`,
    `main line red: ${red} of ${total} checks (base ${main.base.red} of ${main.base.total}, held-out ${main.heldOut.red} of ${main.heldOut.total})`,
    `over the money line: ${money.over} tickets, ${money.green} went green`,
  ];
  if (trend.base === undefined || trend.latest === undefined) {
    lines.push(
      `passes per story: ${trend.finished} finished tickets, ${2 * TREND_WINDOW} needed to compare the first ${TREND_WINDOW} with the last ${TREND_WINDOW}`,
    );
  } else {
    const change =
      trend.base > 0
        ? ` (${trend.latest >= trend.base ? "+" : ""}${round(((trend.latest - trend.base) / trend.base) * 100)}%)`
        : "";
    lines.push(
      `passes per story: median ${round(trend.latest)} over the last ${TREND_WINDOW} against ${round(trend.base)} over the first ${TREND_WINDOW}${change}${trend.flagged ? ": a rise of 20% or more, review the builder loop" : ""}`,
    );
  }
  return lines;
}

export type MeasuresInput = {
  board: BoardState;
  steps: MeasureStep[];
  /** How many spec stories a ticket delivers; a ticket with none counts as one. */
  stories: (ticket: string) => number;
  /** The builds of one run. Absent: every build of the project. */
  builds?: ReadonlySet<string>;
};

/**
 * Every measure of a digest, folded from the two logs. The passes per story read every finished ticket
 * of the project, in the order they were planned, because the trend spans runs.
 */
export function measuresOf(input: MeasuresInput): Measures {
  const { board, steps, builds } = input;
  const flagged = [...board.tickets.values()].filter(
    (t) => t.overBudget !== undefined && (!builds || builds.has(t.overBudget.build)),
  );
  const passes = new Map<string, number>();
  for (const pass of board.passLog ?? []) {
    passes.set(pass.ticket, (passes.get(pass.ticket) ?? 0) + 1);
  }
  const finished = [...board.tickets.values()]
    .filter((t) => t.column === "done" && !t.archived)
    .map((t) => ({ passes: passes.get(t.id) ?? 0, stories: input.stories(t.id) }));
  return {
    arbiter: arbiterCounts(steps, builds),
    mainLine: mainLineCounts(steps),
    money: moneyCounts(flagged),
    trend: passesTrend(finished),
  };
}
