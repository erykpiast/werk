// Which messages of a conversation a recall prints. See #agents-cli-convos.
// It reads no file; the caller hands it the stored lines.
import type { StoredLine } from "./chat-log";

export type RecallOptions = {
  /** Case-insensitive terms; a message must hold all of them. */
  grep: string[];
  /** Messages to add on each side of a match. */
  context: number;
  /** Keep only the last messages. */
  tail?: number;
  /** Cut each message to this many characters. */
  maxChars: number;
  /** Show tool calls and tool results. */
  tools: boolean;
  /** Show the text that the tooling adds. */
  thinking: boolean;
};

export const DEFAULT_MAX_CHARS = 2000;

/** The kinds of line that stay hidden unless the reader asks for them. */
function visible(line: StoredLine, options: RecallOptions): boolean {
  if (line.kind === "spoken") return true;
  if (line.kind === "tooling") return options.thinking;
  return line.kind !== undefined && options.tools;
}

/** The lines to print, in log order. */
export function recall(lines: StoredLine[], options: RecallOptions): StoredLine[] {
  const shown = lines.filter((line) => visible(line, options));
  const terms = options.grep.map((term) => term.toLowerCase());
  let chosen = shown;
  if (terms.length > 0) {
    const keep = new Set<number>();
    for (const [index, line] of shown.entries()) {
      const text = (line.text ?? "").toLowerCase();
      if (!terms.every((term) => text.includes(term))) continue;
      const from = Math.max(0, index - options.context);
      for (let i = from; i <= Math.min(shown.length - 1, index + options.context); i++) keep.add(i);
    }
    chosen = shown.filter((_, index) => keep.has(index));
  }
  if (options.tail !== undefined) chosen = options.tail === 0 ? [] : chosen.slice(-options.tail);
  return chosen.map((line) => {
    const text = line.text ?? "";
    return text.length > options.maxChars
      ? { ...line, text: `${text.slice(0, options.maxChars)}…` }
      : line;
  });
}

/** One printed line of a message: its position, its speaker and its text. */
export function formatMessage(line: StoredLine): string {
  const label = line.kind === undefined || line.kind === "spoken" ? "" : `[${line.kind}] `;
  return `${line.n} ${line.speaker ?? "?"}: ${label}${line.text ?? ""}`;
}
