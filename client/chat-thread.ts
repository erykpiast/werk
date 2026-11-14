// The chat thread as a pure state: turns with their parts, and the state of the header row.
// See #chat-turns, #chat-stream, #chat-pane-layout and #chat-approval.
import type { PublicAsk } from "../server/chat/ask";

export type Shown = { n: number; speaker: "person" | "agent"; kind: string; text: string };

export type Part = {
  id: string;
  kind: "text" | "thinking" | "tool call" | "tool result";
  text: string;
  /** True while the part streams; the finished block replaces it. */
  streaming: boolean;
};

export type Turn = {
  name: string;
  /** The person's words. A turn that the server opened has none. */
  text?: string;
  /** The images of the person's message, each under its token number. */
  images?: { n: number; name: string }[];
  status: "waiting" | "running" | "ended";
  parts: Part[];
  end?: { durationMs: number; costUsd: number; error?: string; exit?: string };
};

export type AgentState = "thinking" | "tool" | "writing";

export type Activity = { state: AgentState; seconds: number; tokens: number; at: number };

export type Thread = {
  turns: Turn[];
  running: boolean;
  activity: Activity | undefined;
  /** The questions that wait for the person, the oldest first. */
  asks: PublicAsk[];
  /** The whole error of an agent that exited on its own, until the next agent starts. */
  dead?: string;
  /** How many background tasks of the agent run. See #chat-background-agents. */
  tasks: number;
};

export const EMPTY: Thread = { turns: [], running: false, activity: undefined, asks: [], tasks: 0 };

/** The line under a message that an exit stopped. */
export const NOT_DELIVERED = "Your message was not delivered. Send it again.";

export type Action =
  | {
      type: "read";
      messages: Shown[];
      open: string[];
      /** Turns whose send request has not answered yet: the log cannot hold them. */
      sending?: string[];
      asks?: PublicAsk[];
      dead?: string;
      tasks?: number;
    }
  | { type: "send"; turn: string; text: string; images?: { n: number; name: string }[] }
  | { type: "refused"; turn: string }
  | { type: "event"; kind: string; data: unknown; at: number };

type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Obj) : undefined;

const IMAGE_LINE = /^\[Image #(\d+)\] is the file (.+)$/;
const OPEN_LINE = "Open each image file above with your read tool before you answer.";

/**
 * The person's words and images of a stored message. The server appends one line per image and a
 * request to open them; the page shows the images under their numbers instead of those lines.
 */
export function splitImages(text: string): { text: string; images: { n: number; name: string }[] } {
  const lines = text.split("\n");
  if (lines.at(-1) !== OPEN_LINE) return { text, images: [] };
  const images: { n: number; name: string }[] = [];
  let end = lines.length - 1;
  while (end > 0) {
    const found = IMAGE_LINE.exec(lines[end - 1] ?? "");
    if (!found) break;
    images.unshift({ n: Number(found[1]), name: (found[2] as string).split(/[\\/]/).pop() ?? "" });
    end -= 1;
  }
  if (images.length === 0) return { text, images };
  return { text: lines.slice(0, end).join("\n").replace(/\n+$/, ""), images };
}

/** The turns of a stored log: a spoken line of the person opens a turn, the agent's lines follow it. */
export function turnsOfLog(messages: Shown[]): Turn[] {
  const turns: Turn[] = [];
  for (const line of messages) {
    if (line.speaker === "person") {
      if (line.kind !== "spoken") continue;
      const { text, images } = splitImages(line.text);
      turns.push({
        name: `log-${line.n}`,
        text,
        ...(images.length === 0 ? {} : { images }),
        status: "ended",
        parts: [],
      });
      continue;
    }
    let turn = turns.at(-1);
    if (!turn) {
      turn = { name: `log-${line.n}`, status: "ended", parts: [] };
      turns.push(turn);
    }
    const kind = line.kind === "spoken" ? "text" : line.kind;
    if (kind !== "text" && kind !== "tool call" && kind !== "tool result") continue;
    turn.parts.push({ id: `log-${line.n}`, kind, text: line.text, streaming: false });
  }
  return turns;
}

const replace = (thread: Thread, name: string, change: (turn: Turn) => Turn): Thread => ({
  ...thread,
  turns: thread.turns.map((turn) => (turn.name === name ? change(turn) : turn)),
});

/** The turn of a name. An event for a turn the page does not know opens one at the bottom. */
function withTurn(thread: Thread, name: string): Thread {
  if (thread.turns.some((turn) => turn.name === name)) return thread;
  return { ...thread, turns: [...thread.turns, { name, status: "running", parts: [] }] };
}

function putPart(turn: Turn, part: Part): Turn {
  const at = turn.parts.findIndex((p) => p.id === part.id);
  if (at < 0) return { ...turn, parts: [...turn.parts, part] };
  return { ...turn, parts: turn.parts.map((p, i) => (i === at ? part : p)) };
}

function onEvent(thread: Thread, kind: string, data: unknown, at: number): Thread {
  const event = obj(data);
  if (kind === "chat-dead" && typeof event?.error === "string") {
    return { ...thread, dead: event.error };
  }
  if (kind === "chat-cleared") return EMPTY;
  if (kind === "chat-tasks") {
    return typeof event?.count === "number" ? { ...thread, tasks: event.count } : thread;
  }
  if (kind === "chat-ask") {
    const ask = obj(event?.ask) as PublicAsk | undefined;
    if (!ask || typeof ask.id !== "string") return thread;
    if (thread.asks.some((have) => have.id === ask.id)) return thread;
    return { ...thread, asks: [...thread.asks, ask] };
  }
  if (kind === "chat-ask-closed") {
    return { ...thread, asks: thread.asks.filter((have) => have.id !== event?.id) };
  }
  if (kind === "chat-alive") {
    const { dead: _dead, ...rest } = thread;
    return rest;
  }
  const name = event?.turn;
  if (!event || typeof name !== "string") return thread;
  if (kind === "chat-turn-start") {
    const known = withTurn(thread, name);
    return {
      ...replace(known, name, (turn) => ({ ...turn, status: "running" })),
      running: true,
      activity: { state: "thinking", seconds: 0, tokens: 0, at },
    };
  }
  if (kind === "chat-turn-end") {
    const end = {
      durationMs: Number(event.durationMs) || 0,
      costUsd: Number(event.costUsd) || 0,
      ...(typeof event.error === "string" ? { error: event.error } : {}),
      ...(typeof event.exit === "string" ? { exit: event.exit } : {}),
    };
    const known = withTurn(thread, name);
    const next = replace(known, name, (turn) => ({
      ...turn,
      status: "ended",
      parts: turn.parts.map((p) => ({ ...p, streaming: false })),
      end,
    }));
    return {
      ...next,
      running: next.turns.some((t) => t.status === "running"),
      activity: undefined,
    };
  }
  if (kind === "chat-status") {
    const state = event.state;
    if (state !== "thinking" && state !== "tool" && state !== "writing") return thread;
    return {
      ...thread,
      running: true,
      activity: {
        state,
        seconds: Number(event.seconds) || 0,
        tokens: Number(event.tokens) || 0,
        at,
      },
    };
  }
  if (kind === "chat-token") {
    const id = event.id;
    if (typeof id !== "string" || typeof event.text !== "string") return thread;
    const text = event.text;
    const thinking = thread.activity?.state === "thinking";
    const known = withTurn(thread, name);
    return replace(known, name, (turn) => {
      const old = turn.parts.find((p) => p.id === id);
      return putPart(turn, {
        id,
        kind: old?.kind ?? (thinking ? "thinking" : "text"),
        text: (old?.text ?? "") + text,
        streaming: true,
      });
    });
  }
  if (kind === "chat-block") {
    const id = event.id;
    const block = event.block;
    if (typeof id !== "string" || typeof event.text !== "string") return thread;
    if (
      block !== "text" &&
      block !== "thinking" &&
      block !== "tool call" &&
      block !== "tool result"
    ) {
      return thread;
    }
    const known = withTurn(thread, name);
    return replace(known, name, (turn) =>
      putPart(turn, { id, kind: block, text: event.text as string, streaming: false }),
    );
  }
  return thread;
}

export function reduce(thread: Thread, action: Action): Thread {
  if (action.type === "send") {
    const turn: Turn = {
      name: action.turn,
      text: action.text,
      ...(action.images === undefined || action.images.length === 0
        ? {}
        : { images: action.images }),
      status: "waiting",
      parts: [],
    };
    return { ...thread, turns: [...thread.turns, turn] };
  }
  if (action.type === "refused") {
    return { ...thread, turns: thread.turns.filter((turn) => turn.name !== action.turn) };
  }
  if (action.type === "read") {
    // The log holds every turn that started. A turn that waits is the page's own until it starts.
    const waiting = thread.turns.filter(
      (turn) =>
        turn.status === "waiting" &&
        (action.open.includes(turn.name) || action.sending?.includes(turn.name)),
    );
    return {
      turns: [...turnsOfLog(action.messages), ...waiting],
      running: action.open.length > 0,
      activity: action.open.length > 0 ? thread.activity : undefined,
      asks: action.asks ?? [],
      tasks: action.tasks ?? 0,
      ...(action.dead === undefined ? {} : { dead: action.dead }),
    };
  }
  return onEvent(thread, action.kind, action.data, action.at);
}

/** What the header row says of the agent's state. */
export function stateLabel(state: AgentState): string {
  return state === "tool" ? "running a tool" : state;
}

/** Seconds of the running turn: the last status plus the time since it arrived. */
export function secondsNow(activity: Activity, now: number): number {
  return activity.seconds + Math.max(0, Math.floor((now - activity.at) / 1000));
}

/** A group of parts of one turn: one text part, or a run of tool parts that shows as one line. */
export type Group =
  | { kind: "text"; part: Part }
  | { kind: "tools"; calls: number; latest: string; parts: Part[] };

/** Consecutive tool calls and results collapse into one group that names the latest call. */
export function groupParts(parts: Part[]): Group[] {
  const groups: Group[] = [];
  for (const part of parts) {
    if (part.kind === "thinking") continue;
    if (part.kind === "text") {
      groups.push({ kind: "text", part });
      continue;
    }
    const last = groups.at(-1);
    const isCall = part.kind === "tool call";
    if (last?.kind === "tools") {
      if (isCall) {
        last.calls += 1;
        last.latest = part.text;
      }
      last.parts.push(part);
    } else {
      groups.push({
        kind: "tools",
        calls: isCall ? 1 : 0,
        latest: isCall ? part.text : "",
        parts: [part],
      });
    }
  }
  return groups;
}

/** True when the log, scrolled to `top` in a box of `height`, is near the bottom of `total`. */
export function nearBottom(top: number, height: number, total: number, slack = 80): boolean {
  return total - (top + height) <= slack;
}

/** The text of a finished turn's last line: its duration and cost. */
export function endLine(end: NonNullable<Turn["end"]>): string {
  const seconds = Math.max(0, Math.round(end.durationMs / 1000));
  const line = `${seconds}s · $${end.costUsd.toFixed(2)}`;
  return end.error === undefined || end.exit !== undefined ? line : `${line} · ${end.error}`;
}
