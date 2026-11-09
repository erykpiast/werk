// What the overseer reads from a session's stream and which limits it applies.
// See #build-overseer, #build-overseer-asks and #build-overseer-silence.
import type { Env, Role } from "./run-policy";

export const SILENCE_ENV = "WERK_SILENCE_MS";
export const SILENCE_BINDER_ENV = "WERK_SILENCE_BINDER_MS";
export const ASK_TIMEOUT_ENV = "WERK_ASK_TIMEOUT_MS";

export const DEFAULT_SILENCE_MS = 60_000;
export const DEFAULT_BINDER_SILENCE_MS = 180_000;
export const DEFAULT_ASK_TIMEOUT_MS = 120_000;

function milliseconds(value: string | undefined, fallback: number): number {
  const parsed = value === undefined ? Number.NaN : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** The silence limit of a role: the held-out binder runs long commands that print nothing until they end. */
export function silenceLimitMs(role: Role, env: Env): number {
  return role === "binder"
    ? milliseconds(env[SILENCE_BINDER_ENV], DEFAULT_BINDER_SILENCE_MS)
    : milliseconds(env[SILENCE_ENV], DEFAULT_SILENCE_MS);
}

export function askTimeoutMs(env: Env): number {
  return milliseconds(env[ASK_TIMEOUT_ENV], DEFAULT_ASK_TIMEOUT_MS);
}

/** What one stream line means to the silence clock and to the count of running tool calls. */
export type LineFacts = {
  /** A piece of model text before its block is finished: it keeps the clock armed and is not logged. */
  partial: boolean;
  /** The ids of tool calls that started in this line. */
  opened: string[];
  /** The ids of tool calls that ended in this line. */
  closed: string[];
};

type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Obj) : undefined;

export function lineFacts(line: string): LineFacts {
  const facts: LineFacts = { partial: false, opened: [], closed: [] };
  let event: Obj | undefined;
  try {
    event = obj(JSON.parse(line));
  } catch {
    return facts;
  }
  if (event?.type === "stream_event") facts.partial = true;
  const content = obj(event?.message)?.content;
  for (const part of Array.isArray(content) ? content : []) {
    const block = obj(part);
    if (typeof block?.id === "string" && block.type === "tool_use") facts.opened.push(block.id);
    if (typeof block?.tool_use_id === "string" && block.type === "tool_result") {
      facts.closed.push(block.tool_use_id);
    }
  }
  return facts;
}

export type Verdict = { verdict: "allow" | "deny"; comment: string };

/** The verdict in a classifier's answer. Anything that is not a clear allow is a deny. */
export function parseVerdict(answer: string | undefined): Verdict {
  const noVerdict: Verdict = { verdict: "deny", comment: "The classifier gave no verdict." };
  if (answer === undefined) return noVerdict;
  const found = /\{[^{}]*\}/.exec(answer);
  if (!found) return { verdict: "deny", comment: "The classifier's answer was unreadable." };
  let parsed: Obj | undefined;
  try {
    parsed = obj(JSON.parse(found[0]));
  } catch {
    return { verdict: "deny", comment: "The classifier's answer was unreadable." };
  }
  const comment = typeof parsed?.comment === "string" ? parsed.comment : "";
  if (parsed?.verdict === "allow") return { verdict: "allow", comment };
  if (parsed?.verdict === "deny") return { verdict: "deny", comment };
  return noVerdict;
}

/** The message that the classification call gets: the tool, its input and the ticket. */
export function classifierPrompt(ask: { tool: string; input: unknown }, ticket: string): string {
  return [
    "You judge one permission ask of a builder agent.",
    "Allow the call only when it makes sense for the ticket below. Otherwise deny it.",
    'Answer with one JSON object and nothing else: {"verdict":"allow"|"deny","comment":"<one sentence why>"}.',
    "",
    `Tool: ${ask.tool}`,
    `Input: ${JSON.stringify(ask.input)}`,
    "",
    "Ticket:",
    ticket,
  ].join("\n");
}
