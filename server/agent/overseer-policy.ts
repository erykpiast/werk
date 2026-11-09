// What the overseer reads from a session's stream and which limits it applies.
// See #build-overseer, #build-overseer-asks, #build-overseer-silence, #build-overseer-inflight and
// #build-overseer-loop.
import type { Env, Role } from "./run-policy";

export const SILENCE_ENV = "WERK_SILENCE_MS";
export const SILENCE_BINDER_ENV = "WERK_SILENCE_BINDER_MS";
export const ASK_TIMEOUT_ENV = "WERK_ASK_TIMEOUT_MS";

export const LOOP_ENV = "WERK_LOOP_MS";
export const CAP_ENV = "WERK_CAP_MS";
export const AGENTS_ENV = "WERK_AGENTS";

export const DEFAULT_LOOP_MS = 300_000;
export const MAX_CAP_MS = 900_000;
export const MAX_AGENTS = 5;
/** The stretches of a cap that a session not judged looping may run: the first, then three more. */
export const MAX_STRETCHES = 4;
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

/** How often the classifier judges whether a session loops. */
export function loopIntervalMs(env: Env): number {
  return milliseconds(env[LOOP_ENV], DEFAULT_LOOP_MS);
}

/** The wall-clock cap of a session, clamped to at most 900 seconds. */
export function capMs(env: Env): number {
  return Math.min(milliseconds(env[CAP_ENV], MAX_CAP_MS), MAX_CAP_MS);
}

/** How many agents a command that runs agents starts at once: at most 5. */
export function agentsAtOnce(env: Env): number {
  const parsed = Number(env[AGENTS_ENV]);
  return Number.isInteger(parsed) && parsed >= 1 ? Math.min(parsed, MAX_AGENTS) : MAX_AGENTS;
}

/** What one stream line means to the silence clock and to the count of running tool calls. */
export type LineFacts = {
  /** A piece of model text before its block is finished: it keeps the clock armed and is not logged. */
  partial: boolean;
  /** The ids of tool calls that started in this line. */
  opened: string[];
  /** The ids of tool calls that ended in this line. */
  closed: string[];
  /** The tool calls that started in this line, with their input. */
  calls: { name: string; input: unknown }[];
};

type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Obj) : undefined;

export function lineFacts(line: string): LineFacts {
  const facts: LineFacts = { partial: false, opened: [], closed: [], calls: [] };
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
    if (typeof block?.id === "string" && block.type === "tool_use") {
      facts.opened.push(block.id);
      facts.calls.push({ name: String(block.name ?? ""), input: block.input });
    }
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

export type LoopVerdict = { looping: boolean; reason: string };

/** The loop verdict in a classifier's answer, or undefined when it gave none that can be read. */
export function parseLoopVerdict(answer: string | undefined): LoopVerdict | undefined {
  if (answer === undefined) return undefined;
  const found = /\{[^{}]*\}/.exec(answer);
  if (!found) return undefined;
  let parsed: Obj | undefined;
  try {
    parsed = obj(JSON.parse(found[0]));
  } catch {
    return undefined;
  }
  const reason = typeof parsed?.reason === "string" ? parsed.reason : "";
  if (parsed?.verdict === "looping") return { looping: true, reason };
  if (parsed?.verdict === "not_looping") return { looping: false, reason };
  return undefined;
}

const SHOWN_CALLS = 50;
const SHOWN_INPUT = 300;

/** The message of the loop classification call: the brief and the tool calls since the last verdict. */
export function loopPrompt(calls: { name: string; input: unknown }[], ticket: string): string {
  const shown = calls.slice(-SHOWN_CALLS).map((call, index) => {
    const input = JSON.stringify(call.input) ?? "";
    return `${index + 1}. ${call.name} ${input.length > SHOWN_INPUT ? `${input.slice(0, SHOWN_INPUT)}...` : input}`;
  });
  return [
    "You judge whether a builder agent loops: it repeats the same steps and makes no progress on the ticket.",
    "Progress is work that moves the ticket forward, even when the steps look alike.",
    'Answer with one JSON object and nothing else: {"verdict":"looping"|"not_looping","reason":"<one or two sentences why>"}.',
    "",
    "Ticket:",
    ticket,
    "",
    `Tool calls since the last verdict (${calls.length}):`,
    ...shown,
  ].join("\n");
}

/** One process of the process table: its id, its parent and the CPU time it has used. */
export type Proc = { pid: number; ppid: number; cpuMs: number };

/** CPU time as `ps` prints it: [[dd-]hh:]mm:ss[.ff]. */
function cpuTime(text: string): number | undefined {
  const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(text);
  if (!match) return undefined;
  const [, days = "0", hours = "0", minutes = "0", seconds = "0"] = match;
  return (
    (((Number(days) * 24 + Number(hours)) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000
  );
}

/** The rows of `ps -A -o pid=,ppid=,time=`. A row that cannot be read is left out. */
export function parseProcessTable(text: string): Proc[] {
  const procs: Proc[] = [];
  for (const row of text.split("\n")) {
    const [pid, ppid, time] = row.trim().split(/\s+/);
    const cpuMs = cpuTime(time ?? "");
    if (cpuMs !== undefined && Number.isInteger(Number(pid)) && Number.isInteger(Number(ppid))) {
      procs.push({ pid: Number(pid), ppid: Number(ppid), cpuMs });
    }
  }
  return procs;
}

/** Every process below `root`, at any depth. */
export function descendants(table: Proc[], root: number): Proc[] {
  const found: Proc[] = [];
  const parents = new Set([root]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const proc of table) {
      if (parents.has(proc.ppid) && !parents.has(proc.pid)) {
        parents.add(proc.pid);
        found.push(proc);
        grew = true;
      }
    }
  }
  return found;
}
