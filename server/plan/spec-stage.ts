// The spec stage of a plan: checks the scope, runs the spec writer in the plan folder of the
// project's own store and proposes its answers as ghost cards. See #plan-stage, #plan-answers,
// #plan-reads-target and #agents-cli-plan. Every stop is a Stop with the message that names its cause.
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { runAgent } from "../agent/runner";
import type { BoardState } from "../board/fold";
import type { MapState } from "../map/fold";
import { proposeAnswers } from "../map/propose-answers";
import type { MapStore } from "../map/store";
import { LOG_FILE } from "../map/store";
import { cardVersions } from "../ticket/card-version";
import { type IndexCard, type PromptScopeCard, specPrompt } from "../ticket/plan-prompt";
import { planScope, type ScopeCard } from "../ticket/plan-scope";
import { specStories } from "../ticket/spec";
import { parseAnswers } from "../ticket/writer-lists";

/** The plan stops: every stop exits 2 and prints this message. */
export class Stop extends Error {}

/** The run id that every step of one plan shares. */
export const planRun = (subtree: string): string => `plan-${subtree}`;

/** The plan folder of a subtree in the project's own store. */
export const planFolder = (mapDir: string, subtree: string): string =>
  join(mapDir, "plans", subtree);

export const SPEC_FILE = "spec.md";
export const ANSWERS_FILE = "answers.json";

export type SpecStageInput = {
  subtree: string;
  map: MapStore;
  board: BoardState;
  /** Seconds. */
  timeout: number;
  /** Seconds. */
  silence: number;
  say: (line: string) => void;
};

export type SpecStageResult = {
  spec: string;
  stories: number[];
  proposed: string[];
  scope: ScopeCard[];
};

/** Reads the end of a writer session: why it did not finish cleanly, or undefined when it did. */
function failure(
  run: Awaited<ReturnType<typeof runAgent>>,
  reply: { seen: boolean; error: boolean },
  input: Pick<SpecStageInput, "timeout" | "silence">,
): string | undefined {
  switch (run.cancelled) {
    case "silence":
      return `no output for ${input.silence} seconds (the silence cap)`;
    case "cap":
      return `it ran past the wall-clock cap of ${input.timeout} seconds`;
    case "frozen":
      return "a tool call of it froze";
    case "loop":
      return `it looped${run.loopReason === undefined ? "" : `: ${run.loopReason}`}`;
  }
  if (reply.error) return "it ended with an error result";
  if (!reply.seen && run.exit.code !== 0) {
    const detail = run.exit.stderr.trim().split("\n").at(-1);
    return `it crashed or exited with an error (exit code ${run.exit.code}${detail ? `: ${detail}` : ""})`;
  }
  return undefined;
}

/** The scope cards in full and the index of the other decided cards, as the writers' prompts take them. */
export function scopePrompt(
  map: MapState,
  scope: ScopeCard[],
): { promptScope: PromptScopeCard[]; index: IndexCard[] } {
  const inScope = new Set(scope.map((card) => card.id));
  const promptScope = scope.map((card) => {
    const node = map.nodes.get(card.id);
    return {
      id: card.id,
      title: node?.title ?? "",
      status: node?.status ?? "",
      why: node?.why ?? "",
      body: node?.body ?? "",
      tier: card.tier,
      built: card.built,
    };
  });
  // An open or proto card is no decision, so the index leaves it out.
  const index = [...map.nodes.values()]
    .filter((n) => n.kind === "card" && !n.ghost && n.status === "decided" && !inScope.has(n.id))
    .map((n) => ({ id: n.id, title: n.title }));
  return { promptScope, index };
}

export type WriterRun = {
  role: "spec-writer" | "ticket-writer";
  folder: string;
  prompt: string;
  subtree: string;
  mapDir: string;
  /** The files the writer may write: paths or globs. */
  writes: string[];
  timeout: number;
  silence: number;
};

/** Runs one writer session in its folder and throws Stop when it did not end cleanly. */
export async function runWriter(input: WriterRun): Promise<void> {
  const reply = { seen: false, error: false };
  const run = await runAgent({
    role: input.role,
    cwd: input.folder,
    prompt: input.prompt,
    run: planRun(input.subtree),
    mapDir: input.mapDir,
    writes: input.writes,
    silenceMs: input.silence * 1000,
    capMs: input.timeout * 1000,
    onLine(line) {
      try {
        const event = JSON.parse(line) as { type?: string; is_error?: unknown };
        if (event.type === "result") {
          reply.seen = true;
          reply.error = event.is_error === true;
        }
      } catch {}
    },
  });
  const cause = failure(run, reply, input);
  const name = input.role === "spec-writer" ? "spec writer" : "ticket writer";
  if (cause !== undefined) throw new Stop(`plan: the ${name} stopped: ${cause}`);
}

/** Walks the scope, runs the spec writer and proposes its answers. Throws Stop to stop the plan. */
export async function runSpecStage(input: SpecStageInput): Promise<SpecStageResult> {
  const { subtree, map: store, board, say } = input;
  const { map } = store.read();
  const root = map.nodes.get(subtree);
  if (root === undefined || root.kind !== "card" || root.ghost) {
    throw new Stop(`plan: no card ${subtree} is in the map`);
  }
  const logText = readFileSync(join(store.dir, LOG_FILE), "utf8");
  const versions = cardVersions(logText);
  const done = [...board.tickets.values()].filter((t) => t.column === "done");
  const { scope, blockers } = planScope(map as MapState, done, versions, subtree);
  if (blockers.length > 0) {
    throw new Stop(
      `plan: the scope of ${subtree} has open or proto first-tier cards, so no agent starts: ${blockers
        .map((id) => `#${id} — ${map.nodes.get(id)?.title ?? ""}`)
        .join("; ")}`,
    );
  }
  say(`plan: scope of ${subtree}: ${scope.length} cards, no first-tier card is open`);

  const { promptScope, index } = scopePrompt(map as MapState, scope);

  const folder = planFolder(store.dir, subtree);
  mkdirSync(folder, { recursive: true });
  const specPath = join(folder, SPEC_FILE);
  const answersPath = join(folder, ANSWERS_FILE);
  rmSync(answersPath, { force: true });
  const existingSpec = existsSync(specPath) ? readFileSync(specPath, "utf8") : undefined;
  const prompt = specPrompt({
    subtree,
    scope: promptScope,
    index,
    ...(board.target === undefined ? {} : { target: board.target }),
    outputFile: specPath,
    answersFile: answersPath,
    ...(existingSpec === undefined ? {} : { existingSpec }),
  });

  say(`plan: spec writer starts in ${folder}`);
  await runWriter({
    role: "spec-writer",
    folder,
    prompt,
    subtree,
    mapDir: store.dir,
    writes: [specPath, answersPath],
    timeout: input.timeout,
    silence: input.silence,
  });

  const answers = parseAnswers(
    existsSync(answersPath) ? readFileSync(answersPath, "utf8") : undefined,
  );
  if (answers.error !== undefined)
    throw new Stop(`plan: the spec writer's answers: ${answers.error}`);
  const known = store.read().map.nodes;
  for (const answer of answers.entries) {
    if (known.has(answer.id)) {
      throw new Stop(`plan: the answer id ${answer.id} exists in the map, so nothing is proposed`);
    }
  }
  const spec = existsSync(specPath) ? readFileSync(specPath, "utf8") : undefined;
  if (spec === undefined) throw new Stop("plan: the spec writer wrote no spec");
  const stories = specStories(spec) ?? [];
  if (stories.length === 0) throw new Stop("plan: the spec has no numbered user story");
  say(`plan: spec written with ${stories.length} user stories`);

  let proposed: string[];
  try {
    proposed = proposeAnswers(store, answers.entries, subtree, "me");
  } catch (error) {
    throw new Stop(`plan: ${(error as Error).message}`);
  }
  say(`plan: ${proposed.length} answers proposed as ghost cards under ${subtree}`);
  return { spec, stories, proposed, scope };
}
