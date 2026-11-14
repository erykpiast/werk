// The passes of one ticket as one flat row of tabs, oldest first: every pass of every build, labelled
// with its build and its pass number, in the state its pass record gives. See #ui-board-pipeline.
// Pure: the ticket's builds, the pass records and the pipeline steps in, the tabs out.
import { type JudgeRecord, judgeOutcome } from "./step-outcome";

export type PassState = "running" | "failed" | "passed" | "pending";

/** One pipeline step in a pass, as the tab carries it. */
export type PassStep = {
  stepId: string;
  step: string;
  startedAt: string;
  endedAt?: string;
  result?: string;
  gate?: string;
  cause?: string;
  wallMs?: number;
};

export type PassTab = {
  /** The id of the build the pass belongs to, for the read of one step. */
  run: string;
  /** The build's number among the ticket's builds, from 1, in the order the builds started. */
  build: number;
  pass: number;
  /** Two numbers and no word, such as `1 - 2`. */
  label: string;
  state: PassState;
  steps: PassStep[];
};

export type PassBuild = { id: string; passes: number; ended?: string };

export type PassFacts = {
  /** The ticket's builds in the order they started. */
  builds: PassBuild[];
  /** The ticket's pass records. */
  records: ({ build: string; pass: number; result: string } & JudgeRecord)[];
  /** The pipeline steps; those of other runs are ignored. */
  steps: {
    run: string;
    stepId: string;
    step: string;
    startedAt: string;
    pass?: number;
    endedAt?: string;
    result?: string;
    gate?: string;
    cause?: string;
    wallMs?: number;
  }[];
  /** True while a session builds the ticket now. */
  building: boolean;
};

const STATE_OF: Record<string, PassState> = { green: "passed", red: "failed" };

/** The pass number a check's step id carries after its build id, such as `b1-p2-test`. */
function passInId(stepId: string, build: string): number | undefined {
  if (!stepId.startsWith(`${build}-p`)) return undefined;
  const digits = /^(\d+)-/.exec(stepId.slice(build.length + 2))?.[1];
  const pass = digits === undefined ? undefined : Number(digits);
  return pass !== undefined && pass >= 1 ? pass : undefined;
}

export function foldPasses(facts: PassFacts): PassTab[] {
  const tabs: PassTab[] = [];
  facts.builds.forEach((build, index) => {
    const number = index + 1;
    const mine = facts.steps.filter((s) => s.run === build.id);
    // A step's pass: its own number, then the number in a check's step id.
    const numbered = mine.map((s) => ({ s, pass: s.pass ?? passInId(s.stepId, build.id) }));
    const start = new Map<number, string>();
    for (const { s, pass } of numbered) {
      if (pass === undefined) continue;
      const first = start.get(pass);
      if (first === undefined || s.startedAt < first) start.set(pass, s.startedAt);
    }
    const recordOf = new Map(
      facts.records.filter((r) => r.build === build.id).map((r) => [r.pass, r]),
    );
    const records = new Map([...recordOf].map(([pass, r]) => [pass, r.result]));
    const live = facts.building && build.ended === undefined ? build.passes + 1 : undefined;
    const passes = new Set<number>([...start.keys(), ...records.keys()]);
    if (live !== undefined) passes.add(live);
    const order = [...passes].sort((a, b) => a - b);
    const grouped = new Map<number, PassStep[]>(order.map((p) => [p, []]));
    for (const { s, pass } of numbered) {
      // A step with no number goes into the latest pass that started at or before it, else the first.
      const into =
        pass ??
        [...order]
          .reverse()
          .find((p) => (start.get(p) ?? "") !== "" && (start.get(p) as string) <= s.startedAt) ??
        order[0];
      if (into === undefined) continue;
      // A judge's session ends ok even when its verdict fails the pass, so its verdict is read from the record.
      const judged = judgeOutcome(s.step, recordOf.get(into));
      const result = judged?.result ?? s.result;
      const gate = s.gate ?? judged?.gate;
      const cause = s.cause ?? judged?.cause;
      grouped.get(into)?.push({
        stepId: s.stepId,
        step: s.step,
        startedAt: s.startedAt,
        ...(s.endedAt ? { endedAt: s.endedAt } : {}),
        ...(result ? { result } : {}),
        ...(gate ? { gate } : {}),
        ...(cause ? { cause } : {}),
        ...(s.wallMs === undefined ? {} : { wallMs: s.wallMs }),
      });
    }
    for (const pass of order) {
      const result = records.get(pass);
      const state: PassState =
        result !== undefined
          ? (STATE_OF[result] ?? "pending")
          : pass === live
            ? "running"
            : "pending";
      const steps = (grouped.get(pass) ?? []).sort((a, b) =>
        a.startedAt.localeCompare(b.startedAt),
      );
      tabs.push({ run: build.id, build: number, pass, label: `${number} - ${pass}`, state, steps });
    }
  });
  return tabs;
}

/** The label that opens selected: the running pass, otherwise the last one. */
export function defaultTab(tabs: PassTab[]): string | undefined {
  return (tabs.find((t) => t.state === "running") ?? tabs.at(-1))?.label;
}
