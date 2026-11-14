// The fold of the pipeline log: one event per line, one fold, every measure of a step. See #ms-store.
// The log is separate from the decision log, so this fold shares no state with the map's.

export type Tokens = { input: number; output: number; cacheRead: number; cacheWrite: number };

/** What a step cost: dollars and the token breakdown. */
export type Cost = { usd: number; tokens: Tokens };

/** Which werk code ran: the commit, and a hash of the uncommitted changes when there were any. See #pipe-stamp. */
export type Stamp = { commit: string; hash?: string };

export type Step = {
  /** The id that every event of one plan or build shares. */
  run: string;
  /** The id that pairs a started event with its ended event within the run. */
  stepId: string;
  /** What the step is: a plan, a build, a builder pass, a check, a grader. */
  step: string;
  startedAt: string;
  /** The builder pass the step belongs to, 1 or more; absent on a step that no pass started. */
  pass?: number;
  stamp?: Stamp;
  /** Why the step started, for a role with more than one cause: the arbiter's gap or dispute. */
  startCause?: string;
  /** Set when the step ended. */
  endedAt?: string;
  wallMs?: number;
  cost?: Cost;
  result?: string;
  gate?: string;
  cause?: string;
  /** The exit code of a check step; absent on every other step. */
  exitCode?: number | null;
  /** The untracked detail file the ended event names. */
  detail?: string;
};

/** A line of the log that the fold did not apply, with its position and a plain reason. */
export type SetAside = { line: number; rule: string };

export type PipelineState = { steps: Map<string, Step> };

const stepKey = (run: string, stepId: string) => JSON.stringify([run, stepId]);

export type PipelineFold = { steps: Step[]; setAside: SetAside[] };

type Event = { type: string } & Record<string, unknown>;

const TOKEN_KEYS = ["input", "output", "cacheRead", "cacheWrite"] as const;

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";
const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

/** The cost of an event, or the reason that it is not one. */
function readCost(value: unknown): Cost | string {
  const cost = value as { usd?: unknown; tokens?: Record<string, unknown> } | null;
  if (typeof cost !== "object" || cost === null) return "a cost needs usd and a token breakdown";
  if (!isCount(cost.usd)) return "a cost needs usd as a number of zero or more";
  const tokens = cost.tokens;
  if (typeof tokens !== "object" || tokens === null) return "a cost needs a token breakdown";
  const counted = {} as Tokens;
  for (const key of TOKEN_KEYS) {
    const count = tokens[key];
    if (!isCount(count)) return `a cost needs ${key} tokens as a number of zero or more`;
    counted[key] = count;
  }
  return { usd: cost.usd, tokens: counted };
}

/** Checks one event against the steps so far and applies it. Returns the rule it breaks, or undefined. */
export function applyPipelineEvent(state: PipelineState, event: Event): string | undefined {
  const { run } = event;
  if (!isText(run)) return `a ${event.type} event needs a run id`;
  const { stepId } = event;
  if (!isText(stepId)) return `a ${event.type} event needs a step id`;
  const where = `step ${stepId} of run ${run}`;
  const step = state.steps.get(stepKey(run, stepId));
  switch (event.type) {
    case "step_started": {
      if (step) return `${where} already started`;
      if (!isText(event.step)) return "a started event needs a step name";
      if (!isText(event.at)) return "a started event needs a time";
      if (
        event.pass !== undefined &&
        !(typeof event.pass === "number" && Number.isInteger(event.pass) && event.pass >= 1)
      ) {
        return "a pass number is a whole number of 1 or more";
      }
      const raw = event.stamp as { commit?: unknown; hash?: unknown } | null | undefined;
      let stamp: Stamp | undefined;
      if (raw !== undefined) {
        if (typeof raw !== "object" || raw === null || !isText(raw.commit)) {
          return "a stamp needs a commit";
        }
        if (raw.hash !== undefined && !isText(raw.hash)) return "a stamp hash is text";
        stamp =
          raw.hash === undefined ? { commit: raw.commit } : { commit: raw.commit, hash: raw.hash };
      }
      state.steps.set(stepKey(run, stepId), {
        run,
        stepId,
        step: event.step,
        startedAt: event.at,
        ...(typeof event.pass === "number" ? { pass: event.pass } : {}),
        stamp,
        ...(isText(event.cause) ? { startCause: event.cause } : {}),
      });
      return undefined;
    }
    case "step_ended": {
      if (!step) return `${where} has no started step`;
      if (step.endedAt !== undefined) return `${where} already ended`;
      if (!isText(event.at)) return "an ended event needs a time";
      if (!isCount(event.wallMs)) return "an ended event needs the wall time in milliseconds";
      if (!isText(event.result)) return "an ended event needs a result";
      const cost = readCost(event.cost);
      if (typeof cost === "string") return cost;
      if (event.result === "red" && !(isText(event.gate) && isText(event.cause))) {
        return "a red step needs its gate and its cause";
      }
      Object.assign(step, {
        endedAt: event.at,
        wallMs: event.wallMs,
        cost,
        result: event.result,
        gate: isText(event.gate) ? event.gate : undefined,
        cause: isText(event.cause) ? event.cause : undefined,
        detail: isText(event.detail) ? event.detail : undefined,
        exitCode:
          typeof event.exitCode === "number" || event.exitCode === null
            ? event.exitCode
            : undefined,
      });
      return undefined;
    }
    case "cost_corrected": {
      if (!step) return `${where} has no started step`;
      const cost = readCost(event.cost);
      if (typeof cost === "string") return cost;
      step.cost = cost;
      return undefined;
    }
    default:
      return `unknown event type ${JSON.stringify(event.type)}`;
  }
}

function parseLine(text: string): Event | string {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return "line is not valid JSON";
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return "line is not a JSON object";
  }
  if (typeof (value as { type?: unknown }).type !== "string") return "event has no type";
  return value as Event;
}

/** Folds the whole log from its first line. A line that fits no step is set aside and the rest folds. */
export function foldPipeline(text: string): PipelineFold & { state: PipelineState } {
  const state: PipelineState = { steps: new Map() };
  const setAside: SetAside[] = [];
  for (const [index, raw] of text.split("\n").entries()) {
    if (raw.trim() === "") continue;
    const event = parseLine(raw);
    const rule = typeof event === "string" ? event : applyPipelineEvent(state, event);
    if (rule !== undefined) setAside.push({ line: index + 1, rule });
  }
  return { steps: [...state.steps.values()], setAside, state };
}

/** The rule that the first bad event breaks when all events are appended in order, or undefined. */
export function planPipelineWrite(logText: string, events: Event[]): string | undefined {
  const { state } = foldPipeline(logText);
  for (const event of events) {
    const rule = applyPipelineEvent(state, event);
    if (rule !== undefined) return rule;
  }
  return undefined;
}
