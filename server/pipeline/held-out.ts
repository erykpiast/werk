// The pure parts of a held-out run: what the binder is told, how its report is read, whether it
// stayed inside its folder, and how each step ends. See #val-heldout-binder, #val-heldout-bind-new,
// #val-heldout-notrun, #val-heldout-unbuilt and #val-heldout-base-env.
import type { Step } from "./steps";

/** The binder's own folder inside the temporary checkout. The browser test run also reads it. */
export const HELD_OUT_FOLDER = "held-out";
/** The kept setup script, in the binder's folder. */
export const SETUP_SCRIPT = "setup.sh";
/** The setting that carries the base folder's path to the binder session, the setup script and the tests. */
export const BASE_ENV = "WERK_HELDOUT_BASE";
/** The setting that carries the checkout's own path to the setup script. */
export const TREE_ENV = "WERK_HELDOUT_TREE";

/** The file that holds the bound test of a step. */
export const testFileOf = (stepId: string): string =>
  `${stepId.replace(/[^A-Za-z0-9_-]+/g, "-")}.e2e.ts`;

/** The binder's time limit: a fixed part for reading the code, and a part for each step it binds. */
export function binderTimeoutMs(stepCount: number): number {
  return 120_000 + 90_000 * Math.max(stepCount, 0);
}

export type BinderStatus = "bound" | "binder-error" | "missing-capability";

export type BinderEntry = {
  step: string;
  status: BinderStatus;
  /** The capability a missing element belongs to, when the status is missing-capability. */
  capability?: string;
  note?: string;
};

const STATUSES: BinderStatus[] = ["bound", "binder-error", "missing-capability"];

/** The binder's report in its reply: a JSON object, bare or in a fenced block. Undefined when none parses. */
export function parseReport(reply: string | undefined): BinderEntry[] | undefined {
  if (reply === undefined) return undefined;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(reply);
  for (const candidate of [reply.trim(), fenced?.[1]?.trim()]) {
    if (candidate === undefined) continue;
    let value: unknown;
    try {
      value = JSON.parse(candidate);
    } catch {
      continue;
    }
    const list = (value as { steps?: unknown } | null)?.steps;
    if (!Array.isArray(list)) continue;
    const entries: BinderEntry[] = [];
    for (const item of list) {
      const entry = item as Partial<Record<keyof BinderEntry, unknown>> | null;
      const step = entry?.step ?? (entry as { id?: unknown } | null)?.id;
      if (typeof step !== "string" || !STATUSES.includes(entry?.status as BinderStatus)) continue;
      entries.push({
        step,
        status: entry?.status as BinderStatus,
        ...(typeof entry?.capability === "string" ? { capability: entry.capability } : {}),
        ...(typeof entry?.note === "string" ? { note: entry.note } : {}),
      });
    }
    return entries;
  }
  return undefined;
}

/** What the run changed in a checkout that is not the binder's own: a path outside its folder. */
const NOT_THE_PRODUCT = ["node_modules"];

/**
 * The paths that a binder changed outside its folder, from `git status --porcelain=v1 -z`. A path is
 * read as stored: the NUL-separated form never quotes an unusual character, so the binder's own file
 * is not mistaken for a change to the product.
 */
export function changedOutside(porcelainZ: string, folder: string = HELD_OUT_FOLDER): string[] {
  const parts = porcelainZ.split("\0").filter((part) => part !== "");
  const paths: string[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] as string;
    paths.push(part.slice(3));
    // A rename or a copy names its source in the next field.
    if (part[0] === "R" || part[0] === "C" || part[1] === "R" || part[1] === "C") {
      index += 1;
      if (parts[index] !== undefined) paths.push(parts[index] as string);
    }
  }
  return paths.filter((path) => {
    if (path === folder || path.startsWith(`${folder}/`)) return false;
    return !NOT_THE_PRODUCT.some((name) => path === name || path.startsWith(`${name}/`));
  });
}

/** The prompt of the binder. It holds the steps, the folder, the base folder and the rules, never a step's source. */
export function binderPrompt(input: { steps: Step[]; hasSetup: boolean }): string {
  const steps = input.steps
    .map((step) => `### ${step.id} (file ${HELD_OUT_FOLDER}/${testFileOf(step.id)})\n${step.text}`)
    .join("\n\n");
  return `You bind held-out steps to browser tests. You read the code of this checkout and write tests for its browser test runner.

## Rules

1. Write the test of each step in ${HELD_OUT_FOLDER}/ and nowhere else. Change no other file of the checkout. A change outside ${HELD_OUT_FOLDER}/ voids your whole report.
2. Never change the text of a step. Map it to user actions and assertions.
3. Never make a test pass. When a test fails, record the failure and stop. Fix only your own errors, such as a typo in a locator.
4. ${
    input.hasSetup
      ? `A setup script ${HELD_OUT_FOLDER}/${SETUP_SCRIPT} exists. Change it only when a step needs a state that the base project lacks.`
      : `Write one setup script, ${HELD_OUT_FOLDER}/${SETUP_SCRIPT}. It builds one base project into the folder named by the setting ${BASE_ENV}, with the command line of this checkout, in a fresh scratch project. The base project holds a map and a git repository.`
  }
5. Each test copies the base project from ${BASE_ENV} into its own folder and works in the copy. The setting ${BASE_ENV} is already in your environment. Do not export it yourself.
6. When you cannot find an element a step names, say which you judge it to be: a binder error (your mistake), or a missing capability. For a missing capability, name the capability: an operation of the command line, a screen or route, a field or kind of event in the log, or a behaviour of an agent.

## Steps

${steps}

Reply with one JSON object and nothing else:
{"steps":[{"step":"<id>","status":"bound"|"binder-error"|"missing-capability","capability":"<name, for a missing capability>","note":"<one line>"}]}`;
}

export type BinderState =
  | { kind: "ok" }
  | { kind: "not-started"; reason: string }
  | { kind: "failed" }
  | { kind: "timed-out" }
  | { kind: "voided"; paths: string[] };

export type StepEnd = {
  step: string;
  result: "green" | "red" | "not-run";
  reason?: string;
  capability?: string;
  /** Why the step leaves the gate for good, when it does. See #val-heldout-own. */
  left?: string;
};

/** Why a green step whose test is green on the base commit too leaves the gate. */
export const LEFT_BASE_GREEN =
  "its test is green on the base commit too, so it tests nothing the ticket built";

export type StepFacts = {
  step: Step;
  /** True when a bound test of the step exists to run now. */
  tested: boolean;
  /** How the bound test ended, when it ran. */
  test?: "green" | "red" | "not-run";
  /** Why the test could not run, when it did not. */
  testReason?: string;
  binder: BinderState;
  entry?: BinderEntry;
  /** The unmerged ticket that owns the capability the binder named, if any. */
  owner?: string;
};

const noRun = (step: string, reason: string, capability?: string): StepEnd => ({
  step,
  result: "not-run",
  reason,
  ...(capability === undefined ? {} : { capability }),
});

/** How one step ends: green, red, or not run. A red step always points at the ticket's code. */
export function judgeStep(facts: StepFacts): StepEnd {
  const id = facts.step.id;
  if (facts.step.notRun !== undefined) return noRun(id, facts.step.notRun);
  if (facts.tested) {
    if (facts.test === "not-run") {
      return noRun(id, facts.testReason ?? "the check could not run the bound test");
    }
    if (facts.test === "green") return { step: id, result: "green" };
    return {
      step: id,
      result: "red",
      ...(facts.testReason === undefined ? {} : { reason: facts.testReason }),
    };
  }
  const binder = facts.binder;
  if (binder.kind === "not-started") return noRun(id, `binder error: ${binder.reason}`);
  if (binder.kind === "timed-out") return noRun(id, "the binder hit its time limit");
  if (binder.kind === "failed") return noRun(id, "the binder session failed");
  if (binder.kind === "voided") {
    return noRun(id, `the binder changed ${binder.paths.join(", ")} outside its folder`);
  }
  const entry = facts.entry;
  if (entry?.status === "missing-capability") {
    const capability = entry.capability ?? "an unnamed capability";
    if (facts.owner !== undefined) {
      return noRun(
        id,
        `the capability ${capability} belongs to ${facts.owner}, not merged`,
        capability,
      );
    }
    return {
      step: id,
      result: "red",
      reason: `the capability ${capability} is missing and no unmerged ticket owns it`,
      capability,
    };
  }
  if (entry?.status === "binder-error")
    return noRun(id, `binder error: ${entry.note ?? "no detail"}`);
  return noRun(id, "the binder could not bind the step");
}
