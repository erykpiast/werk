// Reads the agent's streaming JSON output into parts. See #chat-stream, #chat-log and #chat-resume.

import { type Ask, cancelledAsk, parseAsk } from "./ask";
import { callTokens } from "./model";

/** The state the pane shows while a turn runs. */
export type State = "thinking" | "tool" | "writing";
export type BlockKind = "text" | "thinking" | "tool call" | "tool result";

export type Part =
  | { kind: "session"; id: string }
  | { kind: "state"; state: State }
  | { kind: "token"; id: string; text: string }
  | { kind: "tokens"; output: number; start: boolean }
  | { kind: "block"; id: string; block: BlockKind; text: string; tool?: string }
  | { kind: "usage"; used: number }
  /** The command names of an agent's start event, without the leading slash. */
  | { kind: "commands"; names: string[] }
  /** The length of the full list of running background tasks. */
  | { kind: "tasks"; count: number }
  | { kind: "ask"; ask: Ask }
  | { kind: "ask-cancel"; id: string }
  | {
      kind: "end";
      error?: string;
      durationMs: number;
      costUsd: number;
      /** The context window of each model that the result lists, by model id. */
      windows: Record<string, number>;
    };

/** The text that Claude Code prints when the stored session does not exist. */
const NO_SUCH_SESSION = "No conversation found with session ID";

/** True when an output text says that the session to resume does not exist. */
export function isNoSuchSession(text: string): boolean {
  return text.includes(NO_SUCH_SESSION);
}

type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Obj) : undefined;
const str = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
const num = (value: unknown): number => (typeof value === "number" ? value : 0);

const STREAM_STATE: Record<string, State> = {
  thinking: "thinking",
  tool_use: "tool",
  server_tool_use: "tool",
  text: "writing",
};

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part) => str(obj(part)?.text) ?? "").join("");
}

function windowsOf(modelUsage: unknown): Record<string, number> {
  const windows: Record<string, number> = {};
  for (const [model, entry] of Object.entries(obj(modelUsage) ?? {})) {
    const size = obj(entry)?.contextWindow;
    if (typeof size === "number" && size > 0) windows[model] = size;
  }
  return windows;
}

/**
 * A reader of output lines. It keeps the id of the message that streams and how many blocks of each
 * message finished, so a streamed block and its finished form get the same id.
 */
export function makeStreamReader(): (line: string) => Part[] {
  let session: string | undefined;
  let streaming = "";
  const finished = new Map<string, number>();

  const finish = (message: string): string => {
    const index = finished.get(message) ?? 0;
    finished.set(message, index + 1);
    return `${message}:${index}`;
  };

  return (line) => {
    let event: Obj | undefined;
    try {
      event = obj(JSON.parse(line));
    } catch {
      return [];
    }
    if (!event) return [];
    const parts: Part[] = [];
    const id = str(event.session_id);
    if (id !== undefined && id !== "" && id !== session) {
      session = id;
      parts.push({ kind: "session", id });
    }

    if (
      event.type === "system" &&
      event.subtype === "init" &&
      Array.isArray(event.slash_commands)
    ) {
      const names = event.slash_commands
        .filter((name): name is string => typeof name === "string")
        .map((name) => name.replace(/^\//, ""))
        .filter((name) => name !== "");
      parts.push({ kind: "commands", names });
    }

    if (
      event.type === "system" &&
      event.subtype === "background_tasks_changed" &&
      Array.isArray(event.tasks)
    ) {
      parts.push({ kind: "tasks", count: event.tasks.length });
    }

    const ask = parseAsk(event);
    const cancelled = cancelledAsk(event);
    if (ask) {
      parts.push({ kind: "ask", ask });
    } else if (cancelled !== undefined) {
      parts.push({ kind: "ask-cancel", id: cancelled });
    } else if (event.type === "stream_event") {
      const inner = obj(event.event);
      const type = str(inner?.type);
      if (type === "message_start") {
        const message = obj(inner?.message);
        streaming = str(message?.id) ?? "";
        parts.push({
          kind: "tokens",
          output: num(obj(message?.usage)?.output_tokens),
          start: true,
        });
      } else if (type === "content_block_start") {
        const state = STREAM_STATE[str(obj(inner?.content_block)?.type) ?? ""];
        if (state) parts.push({ kind: "state", state });
      } else if (type === "content_block_delta") {
        const delta = obj(inner?.delta);
        const text = str(delta?.text) ?? str(delta?.thinking);
        if (text) parts.push({ kind: "token", id: `${streaming}:${num(inner?.index)}`, text });
      } else if (type === "message_delta") {
        parts.push({
          kind: "tokens",
          output: num(obj(inner?.usage)?.output_tokens),
          start: false,
        });
      }
    } else if (event.type === "assistant") {
      const message = obj(event.message);
      const messageId = str(message?.id) ?? "";
      const usage = obj(message?.usage);
      // A call of a subagent has its own context, so only the conversation's own calls count.
      const used = usage ? callTokens(usage) : 0;
      if (used > 0 && event.parent_tool_use_id == null) parts.push({ kind: "usage", used });
      const content = Array.isArray(message?.content) ? message.content : [];
      for (const raw of content) {
        const block = obj(raw);
        const type = str(block?.type);
        if (type === "text") {
          parts.push({
            kind: "block",
            id: finish(messageId),
            block: "text",
            text: str(block?.text) ?? "",
          });
        } else if (type === "thinking") {
          parts.push({
            kind: "block",
            id: finish(messageId),
            block: "thinking",
            text: str(block?.thinking) ?? "",
          });
        } else if (type === "tool_use") {
          const tool = str(block?.name) ?? "";
          finish(messageId);
          parts.push({
            kind: "block",
            id: str(block?.id) ?? `${messageId}:tool`,
            block: "tool call",
            tool,
            text: `${tool} ${JSON.stringify(block?.input ?? {})}`,
          });
        }
      }
    } else if (event.type === "user") {
      const content = obj(event.message)?.content;
      for (const raw of Array.isArray(content) ? content : []) {
        const block = obj(raw);
        if (block?.type !== "tool_result") continue;
        parts.push({
          kind: "block",
          id: `${str(block.tool_use_id) ?? ""}:result`,
          block: "tool result",
          text: resultText(block.content),
        });
      }
    } else if (event.type === "result") {
      const failed = event.is_error === true;
      const errors = Array.isArray(event.errors) ? event.errors.map(String).join("\n") : "";
      const text =
        errors || str(event.result) || str(event.subtype) || "the agent reported an error";
      parts.push({
        kind: "end",
        ...(failed ? { error: text } : {}),
        durationMs: num(event.duration_ms),
        costUsd: num(event.total_cost_usd),
        windows: windowsOf(event.modelUsage),
      });
    }
    return parts;
  };
}
