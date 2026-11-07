// The one closed line of a run of tool calls. See #chat-tool-collapse.

/** The inputs that say what a call does, in the order that the first non-empty one is used. */
const MAIN_INPUTS = ["command", "file_path", "path", "pattern", "address", "query", "description"];

const LIMIT = 80;

/** The tool of a call text and the first line of its main input, cut to about 80 characters. */
export function callLabel(call: string): string {
  const space = call.indexOf(" ");
  const tool = space < 0 ? call : call.slice(0, space);
  let input: unknown;
  try {
    input = space < 0 ? undefined : JSON.parse(call.slice(space + 1));
  } catch {
    return tool;
  }
  if (typeof input !== "object" || input === null) return tool;
  for (const key of MAIN_INPUTS) {
    const value = (input as Record<string, unknown>)[key];
    if (typeof value !== "string") continue;
    const line = value
      .split("\n")
      .find((l) => l.trim() !== "")
      ?.trim();
    if (line === undefined) continue;
    return `${tool} ${line.length > LIMIT ? `${line.slice(0, LIMIT)}…` : line}`;
  }
  return tool;
}

/** The line of a run: the latest call, then how many calls the run holds. */
export function toolSummary(latest: string, calls: number): string {
  const count = `${calls} ${calls === 1 ? "call" : "calls"}`;
  return latest === "" ? count : `${callLabel(latest)} · ${count}`;
}
