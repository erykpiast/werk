// Where the builder loop spends its passes: a pure fold of the board log and the pipeline log.
// See #ms-fail. A build is one run of the builder loop over one ticket; a pass that an archive stopped
// counts in none of the numbers.
import type { BoardPass, BoardState } from "../board/fold";
import { median } from "./budget-line";
import { CAUSE_FLAKY, CAUSE_INFRA } from "./check-verdict";
import type { Gate } from "./gate";
import type { MeasureStep } from "./run-measures";

/** Starting thresholds and minimum samples. They are guesses until data exists. See #ms-fail. */
export const CAP_HIT_ABOVE = 0.1;
export const CAP_HIT_MIN_BUILDS = 10;
export const GATE_STREAK = 3;
export const FALSE_FINDING_ABOVE = 0.2;
export const FALSE_FINDING_MIN_FAILS = 5;

/** The gates whose finding a judge makes. */
const JUDGES = ["grader", "review"] as const;

export type JudgeShare = { judge: string; fails: number; falseFindings: number };

export type PassMeasures = {
  builds: number;
  firstPass: number;
  capHits: number;
  /** Passes per build; absent with no build. */
  passes?: { median: number; p90: number; max: number };
  byCause: Record<string, number>;
  byGate: Record<string, number>;
  /** Gate keys that failed at least GATE_STREAK builds in a row, with their longest run. */
  streaks: Record<string, number>;
  judges: JudgeShare[];
  /** Flaky and check-infrastructure causes in the pipeline log. */
  flaky: number;
  infra: number;
};

/** A readable key of the gate that failed a pass. */
export function gateKey(gate: Gate | undefined): string {
  if (gate === undefined) return "unknown";
  switch (gate.kind) {
    case "check":
      return `check ${gate.name}`;
    case "grader":
      return `grader ${gate.card}`;
    case "review":
      return `review ${gate.area}`;
    default:
      return gate.kind;
  }
}

/** The nearest-rank percentile of the values; 0 for none. */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)] ?? 0;
}

const bump = (counts: Record<string, number>, key: string) => {
  counts[key] = (counts[key] ?? 0) + 1;
};

/**
 * A judge finding is false when the next pass of the build is not red on the same gate while the code
 * it names is unchanged (the same tree), or when the arbiter waived the line. See #ms-fail.
 */
function isFalseFinding(
  board: BoardState,
  build: string,
  red: BoardPass,
  next: BoardPass | undefined,
): boolean {
  const gate = red.gate;
  const line =
    gate?.kind === "grader" ? gate.card : gate?.kind === "review" ? gate.area : undefined;
  if (
    line !== undefined &&
    board.rulings?.some((r) => r.build === build && r.line === line && r.ruling === "waive")
  )
    return true;
  if (next === undefined || (next.result === "red" && gateKey(next.gate) === gateKey(gate)))
    return false;
  const tree = red.fingerprint?.tree;
  return tree !== undefined && tree === next.fingerprint?.tree;
}

/** Folds the two logs. Only ended builds count; a stopped pass is set aside before anything is counted. */
export function passMeasuresOf(board: BoardState, steps: MeasureStep[]): PassMeasures {
  const passLog = (board.passLog ?? []).filter((p) => p.stoppedBy === undefined);
  const out: PassMeasures = {
    builds: 0,
    firstPass: 0,
    capHits: 0,
    byCause: {},
    byGate: {},
    streaks: {},
    judges: [],
    flaky: 0,
    infra: 0,
  };
  const counts: number[] = [];
  const running: Record<string, number> = {};
  const longest: Record<string, number> = {};
  const fails: Record<string, { fails: number; falseFindings: number }> = {};
  for (const judge of JUDGES) fails[judge] = { fails: 0, falseFindings: 0 };
  const counted = new Set<string>();
  for (const [id, build] of Object.entries(board.builds ?? {})) {
    if (build.ended === undefined) continue;
    const passes = passLog.filter((p) => p.build === id);
    const first = passes[0];
    if (first === undefined) continue;
    counted.add(id);
    out.builds++;
    counts.push(passes.length);
    if (first.result === "green") out.firstPass++;
    if (build.ended === "capped") out.capHits++;
    const keys = new Set<string>();
    for (const [at, red] of passes.entries()) {
      if (red.result !== "red") continue;
      bump(out.byCause, red.class ?? "unknown");
      const key = gateKey(red.gate);
      bump(out.byGate, key);
      keys.add(key);
      const judge = JUDGES.find((j) => j === red.gate?.kind);
      const share = judge === undefined ? undefined : fails[judge];
      if (share) {
        share.fails++;
        if (isFalseFinding(board, id, red, passes[at + 1])) share.falseFindings++;
      }
    }
    for (const key of Object.keys(running)) if (!keys.has(key)) running[key] = 0;
    for (const key of keys) {
      running[key] = (running[key] ?? 0) + 1;
      longest[key] = Math.max(longest[key] ?? 0, running[key]);
    }
  }
  for (const [key, run] of Object.entries(longest)) if (run >= GATE_STREAK) out.streaks[key] = run;
  if (counts.length > 0) {
    out.passes = {
      median: median(counts),
      p90: percentile(counts, 0.9),
      max: Math.max(...counts),
    };
  }
  out.judges = JUDGES.map((judge) => ({
    judge,
    ...(fails[judge] ?? { fails: 0, falseFindings: 0 }),
  }));
  for (const step of steps) {
    if (!counted.has(step.run)) continue;
    if (step.cause === CAUSE_FLAKY) out.flaky++;
    else if (step.cause === CAUSE_INFRA) out.infra++;
  }
  return out;
}

const percent = (part: number, whole: number) => `${Math.round((part / whole) * 1000) / 10}%`;
const listOf = (counts: Record<string, number>) => {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return entries.length === 0 ? "none" : entries.map(([k, n]) => `${k} ${n}`).join(", ");
};

/** The lines of the pass measures, each number beside its threshold and minimum sample. */
export function passMeasureLines(m: PassMeasures): string[] {
  const lines: string[] = [];
  lines.push(
    m.builds === 0
      ? "first-pass success: no builds yet"
      : `first-pass success: ${m.firstPass} of ${m.builds} builds (${percent(m.firstPass, m.builds)})`,
  );
  const capRule = `threshold: above ${CAP_HIT_ABOVE * 100}% over at least ${CAP_HIT_MIN_BUILDS} builds`;
  if (m.builds < CAP_HIT_MIN_BUILDS) {
    lines.push(
      `cap-hit rate: not enough data (${m.builds} of ${CAP_HIT_MIN_BUILDS} builds; ${capRule})`,
    );
  } else {
    const over = m.capHits / m.builds > CAP_HIT_ABOVE;
    lines.push(
      `cap-hit rate: ${m.capHits} of ${m.builds} builds (${percent(m.capHits, m.builds)}); ${capRule}${over ? ": over, check ticket size and spec quality" : ""}`,
    );
  }
  lines.push(
    m.passes
      ? `passes per build: median ${m.passes.median}, 90th percentile ${m.passes.p90}, maximum ${m.passes.max} over ${m.builds} builds`
      : "passes per build: no builds yet",
  );
  lines.push(`fails by cause: ${listOf(m.byCause)}`);
  lines.push(`fails by gate: ${listOf(m.byGate)}`);
  const streaks = Object.entries(m.streaks);
  lines.push(
    streaks.length === 0
      ? `gate failing builds in a row: none; threshold: one gate failing ${GATE_STREAK} builds in a row`
      : `gate failing builds in a row: ${streaks.map(([k, n]) => `${k} (${n} builds in a row)`).join(", ")}; threshold: one gate failing ${GATE_STREAK} builds in a row: over, make it a check or a rubric line`,
  );
  const falseRule = `threshold: above ${FALSE_FINDING_ABOVE * 100}% over at least ${FALSE_FINDING_MIN_FAILS} fails`;
  for (const j of m.judges) {
    if (j.fails < FALSE_FINDING_MIN_FAILS) {
      lines.push(
        `false findings of the ${j.judge}: not enough data (${j.fails} of ${FALSE_FINDING_MIN_FAILS} fails; ${falseRule})`,
      );
    } else {
      const over = j.falseFindings / j.fails > FALSE_FINDING_ABOVE;
      lines.push(
        `false findings of the ${j.judge}: ${j.falseFindings} of ${j.fails} fails (${percent(j.falseFindings, j.fails)}); ${falseRule}${over ? ": over, fix its prompt" : ""}`,
      );
    }
  }
  const bad = m.flaky + m.infra;
  lines.push(
    `flaky or check-infrastructure fails: ${bad} (flaky ${m.flaky}, check infrastructure ${m.infra}); threshold: any${bad > 0 ? ": fix that check" : ""}`,
  );
  return lines;
}
