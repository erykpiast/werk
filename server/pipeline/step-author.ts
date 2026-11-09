// Starts the step author of a ticket and keeps its steps in werk's store, outside every worktree.
// See #val-heldout-steps, #val-heldout-fresh and #val-heldout-notrun.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAgent } from "../agent/runner";
import { loadEventTypes } from "../map/load-events";
import { LOG_FILE } from "../map/store";
import { cardVersions, versionOf } from "../ticket/card-version";
import type { BriefCard, DecidedCard } from "./brief";
import {
  applyRewrite,
  authorPrompt,
  parseAuthored,
  parseRewrite,
  type Rewrite,
  rewritePrompt,
  type StepsFile,
  staleSteps,
} from "./steps";

/** The folder of the steps files, in the map folder beside the logs. */
export const STEPS_FOLDER = "steps";

export function stepsPath(mapDir: string, ticketId: string): string {
  return join(mapDir, STEPS_FOLDER, `${ticketId.replace(/[^A-Za-z0-9]+/g, "-")}.json`);
}

/** The stored steps of a ticket, or undefined when it has none. */
export function readSteps(mapDir: string, ticketId: string): StepsFile | undefined {
  const path = stepsPath(mapDir, ticketId);
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as StepsFile;
  } catch {
    return undefined;
  }
}

export function writeSteps(mapDir: string, file: StepsFile): void {
  mkdirSync(join(mapDir, STEPS_FOLDER), { recursive: true });
  writeFileSync(stepsPath(mapDir, file.ticket), `${JSON.stringify(file, null, 2)}\n`);
}

/** The reply text of a finished session, read from its result line. */
function replyOf(lines: string[]): string | undefined {
  let reply: string | undefined;
  for (const line of lines) {
    try {
      const event = JSON.parse(line) as { type?: string; result?: unknown };
      if (event.type === "result" && typeof event.result === "string") reply = event.result;
    } catch {}
  }
  return reply;
}

type Ask = {
  prompt: string;
  mapDir: string;
  run: string;
  baseEnv?: Record<string, string | undefined>;
  onStart?: (agent: { stop: () => void }) => void;
};

/** One session of the step author in an empty folder, so it has no code to read. Undefined when it gave no reply. */
async function askAuthor(ask: Ask): Promise<string | undefined> {
  const cwd = mkdtempSync(join(tmpdir(), "werk-step-author-"));
  const lines: string[] = [];
  try {
    await runAgent({
      role: "step-author",
      cwd,
      prompt: ask.prompt,
      run: ask.run,
      mapDir: ask.mapDir,
      ...(ask.baseEnv ? { baseEnv: ask.baseEnv } : {}),
      onLine: (line) => lines.push(line),
      ...(ask.onStart ? { onStart: (agent) => ask.onStart?.(agent) } : {}),
    });
  } catch {
    return undefined;
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
  return replyOf(lines);
}

async function currentVersions(mapDir: string): Promise<(id: string) => number> {
  await loadEventTypes();
  const logPath = join(mapDir, LOG_FILE);
  const versions = cardVersions(existsSync(logPath) ? readFileSync(logPath, "utf8") : "");
  return (id) => versionOf(versions, id);
}

export type AuthorRequest = {
  mapDir: string;
  ticketId: string;
  ticketText: string;
  /** The cited cards, in full. */
  cards: BriefCard[];
  decidedCards: DecidedCard[];
  run: string;
  baseEnv?: Record<string, string | undefined>;
  onStart?: (agent: { stop: () => void }) => void;
};

/**
 * Starts a step author for a ticket that has no steps yet and stores what it writes with the version of
 * each source card. A reply with no usable step stores nothing. Never throws: the build does not wait on it.
 */
export async function authorSteps(request: AuthorRequest): Promise<void> {
  try {
    if (readSteps(request.mapDir, request.ticketId)) return;
    const versions = await currentVersions(request.mapDir);
    const cited = Object.fromEntries(request.cards.map((card) => [card.id, versions(card.id)]));
    const reply = await askAuthor({
      prompt: authorPrompt(request),
      mapDir: request.mapDir,
      run: request.run,
      ...(request.baseEnv ? { baseEnv: request.baseEnv } : {}),
      ...(request.onStart ? { onStart: request.onStart } : {}),
    });
    const steps = parseAuthored(reply, cited);
    if (steps.length > 0) writeSteps(request.mapDir, { ticket: request.ticketId, steps });
  } catch {}
}

export type FreshenRequest = {
  mapDir: string;
  ticketId: string;
  /** The current text of a card, or undefined when the card is gone. */
  card: (id: string) => BriefCard | undefined;
  run: string;
  baseEnv?: Record<string, string | undefined>;
};

/**
 * Sends every step whose source card has a newer version back to the step author. The author rewrites it
 * from the current cards or drops it; a step it could not rewrite is marked not run. Run before held-out
 * steps run. Returns the stored steps.
 */
export async function freshenSteps(request: FreshenRequest): Promise<StepsFile | undefined> {
  let file = readSteps(request.mapDir, request.ticketId);
  if (!file) return undefined;
  const versions = await currentVersions(request.mapDir);
  for (const step of staleSteps(file, versions)) {
    const cards = Object.keys(step.cards).flatMap((id) => request.card(id) ?? []);
    const reply = await askAuthor({
      prompt: rewritePrompt({ step, cards }),
      mapDir: request.mapDir,
      run: request.run,
      ...(request.baseEnv ? { baseEnv: request.baseEnv } : {}),
    });
    const rewrite: Rewrite = parseRewrite(reply);
    file = applyRewrite(file, step, rewrite, versions);
  }
  writeSteps(request.mapDir, file);
  return file;
}
