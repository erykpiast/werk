// The chat log of one conversation: one JSON line per open-card line, person message, finished agent
// text, tool call and tool result. See #chat-log.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import type { ChatPaths } from "./chat-store";

export type Speaker = "person" | "agent";
export type LineKind = "spoken" | "tool call" | "tool result" | "tooling";

/** What a caller says about a line. The log adds the time and the session. */
export type Entry = {
  speaker: Speaker;
  kind: LineKind;
  text: string;
  /** On a person's spoken line: whether a button of the pane sent it. See #chat-next-button. */
  button?: boolean;
};

export type LogLine = Entry & { at: string; session: string };

/** A line that the pane shows, with its position among all lines of the log. */
export type Shown = LogLine & { n: number };

export type ChatLog = {
  /** A new agent starts: its lines wait in memory until it names its session. */
  beginAgent: () => void;
  add: (entry: Entry) => void;
  /** The agent named its session: the waiting lines are written with it. */
  name: (session: string) => void;
  /** The agent is gone. Its waiting lines are written with an empty session, or kept for the next agent. */
  endAgent: (options?: { keep?: boolean }) => void;
  /** The lines the pane shows, waiting lines included. */
  shown: () => Shown[];
  /** How many lines the log holds, waiting lines included: the position of the next line. */
  count: () => number;
};

const KINDS = new Set<string>(["spoken", "tool call", "tool result", "tooling"]);
const SHOWN = new Set<string>(["spoken", "tool call", "tool result"]);

function parse(text: string): LogLine | undefined {
  try {
    const value = JSON.parse(text) as Partial<LogLine>;
    if (
      (value.speaker === "person" || value.speaker === "agent") &&
      typeof value.at === "string" &&
      typeof value.session === "string" &&
      typeof value.text === "string" &&
      typeof value.kind === "string" &&
      KINDS.has(value.kind)
    ) {
      return value as LogLine;
    }
  } catch {}
  return undefined;
}

/** A stored line as it reads, with its position. A missing or unreadable field is left out. */
export type StoredLine = {
  n: number;
  speaker?: string;
  at?: string;
  session?: string;
  kind?: LineKind;
  text?: string;
  button?: boolean;
};

/**
 * Every non-blank line of the stored log, by position from zero. A line that cannot be read, or
 * has an unknown kind, keeps its position and carries no fields. See #map-excerpt-pointer.
 */
export function readStored(paths: ChatPaths): StoredLine[] {
  if (!existsSync(paths.log)) return [];
  const stored = readFileSync(paths.log, "utf8")
    .split("\n")
    .filter((l) => l !== "");
  return stored.map((text, n) => {
    try {
      const value = JSON.parse(text) as Record<string, unknown>;
      if (
        typeof value.kind !== "string" ||
        !KINDS.has(value.kind) ||
        typeof value.text !== "string"
      ) {
        return { n };
      }
      const line: StoredLine = { n, kind: value.kind as LineKind, text: value.text };
      for (const key of ["speaker", "at", "session"] as const) {
        if (typeof value[key] === "string") line[key] = value[key] as string;
      }
      if (typeof value.button === "boolean") line.button = value.button;
      return line;
    } catch {
      return { n };
    }
  });
}

export function makeChatLog(paths: ChatPaths, now: () => Date = () => new Date()): ChatLog {
  let session: string | undefined;
  let waiting: LogLine[] = [];

  const stamp = (entry: Entry, id: string): LogLine => ({
    speaker: entry.speaker,
    at: now().toISOString(),
    session: id,
    kind: entry.kind,
    text: entry.text,
    ...(entry.button === undefined ? {} : { button: entry.button }),
  });
  const write = (lines: LogLine[]) => {
    if (lines.length === 0) return;
    mkdirSync(paths.folder, { recursive: true });
    appendFileSync(paths.log, `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`);
  };

  return {
    beginAgent() {
      session = undefined;
    },
    add(entry) {
      if (session === undefined) waiting.push(stamp(entry, ""));
      else write([stamp(entry, session)]);
    },
    name(id) {
      session = id;
      write(waiting.map((line) => ({ ...line, session: id })));
      waiting = [];
    },
    endAgent(options) {
      if (!options?.keep) {
        write(waiting);
        waiting = [];
      }
      session = undefined;
    },
    count() {
      const stored = existsSync(paths.log) ? readFileSync(paths.log, "utf8").split("\n") : [];
      return stored.filter((l) => l !== "").length + waiting.length;
    },
    shown() {
      const stored = existsSync(paths.log) ? readFileSync(paths.log, "utf8").split("\n") : [];
      const lines: (LogLine | undefined)[] = stored.filter((l) => l !== "").map(parse);
      lines.push(...waiting);
      const shown: Shown[] = [];
      for (const [n, line] of lines.entries()) {
        if (line && SHOWN.has(line.kind)) shown.push({ ...line, n });
      }
      return shown;
    },
  };
}
