// The arguments of the chat agent's launch. See #chat-agent-process, #chat-permissions,
// #chat-model, #chat-effort and #chat-resume.
import type { Grant } from "./ask";
import type { Settings } from "./model";

/** What the agent may run with no question: the file tools, the map's command and a few interpreters. */
export const DEFAULT_ALLOW = [
  "Read",
  "Edit",
  "Write",
  "Glob",
  "Grep",
  "Bash(werk:*)",
  "Bash(bun:*)",
  "Bash(node:*)",
  "Bash(python3:*)",
];

export { DEFAULT_SETTINGS, type Settings } from "./model";

const toolName = (entry: string) => entry.split("(")[0] ?? entry;

/** The default list narrowed to the entries that the allow flag names, by entry or by tool name. */
export function allowedTools(allow: string | undefined): string[] {
  if (allow === undefined) return DEFAULT_ALLOW;
  const named = new Set(
    allow
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item !== ""),
  );
  return DEFAULT_ALLOW.filter((entry) => named.has(entry) || named.has(toolName(entry)));
}

/** The arguments after the program name. The session is resumed only when one is stored. */
export function chatArgs(input: {
  session: string | undefined;
  settings: Settings;
  allow: string | undefined;
  /** The rules and folders that Always allow stored for this conversation. */
  grant?: Grant;
}): string[] {
  const { session, settings } = input;
  const grant = input.grant ?? { rules: [], dirs: [] };
  const args = [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--permission-mode",
    "auto",
    "--allowedTools",
    [...new Set([...allowedTools(input.allow), ...grant.rules])].join(","),
    "--model",
    settings.model,
    "--effort",
    settings.effort,
    ...(settings.advisor === ""
      ? []
      : ["--settings", JSON.stringify({ advisorModel: settings.advisor })]),
  ];
  for (const dir of grant.dirs) args.push("--add-dir", dir);
  if (session !== undefined) args.push("--resume", session);
  return args;
}
