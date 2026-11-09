// One summarised line of a session log, for the live log of a ticket's drawer.
// See #ui-board-drawer and #pipe-builder-running. Pure: the text of a log line in, one line out.

/** One line of the drawer's log: the full time the session log gave it, and a short summary. */
export type LogLine = { at: string; text: string; overseer: boolean };

const LIMIT = 160;

/** The inputs that say what a tool call does, in the order that the first non-empty one is used. */
const MAIN_INPUTS = ["command", "file_path", "path", "pattern", "query", "description"];

type Obj = Record<string, unknown>;

const obj = (value: unknown): Obj | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Obj) : undefined;

/** The first non-empty line of a text, cut to the limit. */
function cut(text: string): string {
  const first = text.split("\n").find((l) => l.trim() !== "") ?? "";
  const line = first.trim();
  return line.length > LIMIT ? `${line.slice(0, LIMIT)}…` : line;
}

function callText(name: unknown, input: unknown): string {
  const fields = obj(input);
  for (const key of MAIN_INPUTS) {
    const value = fields?.[key];
    if (typeof value === "string" && value.trim() !== "") return cut(`${String(name)} ${value}`);
  }
  return String(name);
}

function overseerText(event: Obj): string {
  const act = typeof event.act === "string" ? event.act : "act";
  const detail = ["reason", "verdict", "tool"]
    .map((key) => event[key])
    .find((value) => typeof value === "string" && value !== "");
  return cut(typeof detail === "string" ? `overseer ${act}: ${detail}` : `overseer ${act}`);
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (typeof obj(part)?.text === "string" ? String(obj(part)?.text) : ""))
    .join(" ");
}

/** What one stream event of the agent says, in one short line. */
function eventText(event: Obj): string {
  switch (event.type) {
    case "werk_overseer":
      return overseerText(event);
    case "werk_stderr":
      return cut(`stderr: ${String(event.text ?? "")}`);
    case "result":
      return `result: ${event.is_error === true ? "error" : "done"}`;
    case "system":
      return `system ${String(event.subtype ?? "")}`.trim();
    case "assistant":
    case "user": {
      const content = obj(event.message)?.content;
      const parts = Array.isArray(content) ? content : [];
      const texts = parts.flatMap((raw) => {
        const part = obj(raw);
        if (part?.type === "tool_use") return [callText(part.name, part.input)];
        if (part?.type === "tool_result") {
          const said = cut(contentText(part.content));
          return [said === "" ? "tool result" : `result: ${said}`];
        }
        if (part?.type === "text" && typeof part.text === "string") return [cut(part.text)];
        return [];
      });
      if (texts.length > 0) return texts.join(" · ");
      return typeof content === "string" ? cut(content) : String(event.type);
    }
    default:
      return typeof event.type === "string" ? event.type : "event";
  }
}

/** The summary of one stored log line `{at, line}`; a line that is not JSON keeps its own text. */
export function summariseLine(stored: string): LogLine | undefined {
  let record: Obj | undefined;
  try {
    record = obj(JSON.parse(stored));
  } catch {
    return undefined;
  }
  if (typeof record?.at !== "string" || typeof record.line !== "string") return undefined;
  let event: Obj | undefined;
  try {
    event = obj(JSON.parse(record.line));
  } catch {
    return { at: record.at, text: cut(record.line), overseer: false };
  }
  if (!event) return { at: record.at, text: cut(record.line), overseer: false };
  return { at: record.at, text: eventText(event), overseer: event.type === "werk_overseer" };
}

/** The summarised lines of a session log's text, in order; a line that cannot be read is left out. */
export function summariseLog(text: string): LogLine[] {
  const lines: LogLine[] = [];
  for (const stored of text.split("\n")) {
    if (stored.trim() === "") continue;
    const line = summariseLine(stored);
    if (line) lines.push(line);
  }
  return lines;
}
