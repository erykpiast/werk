// The arguments of the chat agent's launch. See #chat-agent-process, #chat-permissions,
// #chat-model, #chat-effort and #chat-resume.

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

export type Settings = { model: string; advisor: string; effort: string };

/** Sonnet with the Opus advisor, at its own start effort. */
export const DEFAULT_SETTINGS: Settings = {
  model: "claude-sonnet-5-5[1m]",
  advisor: "claude-opus-5-5",
  effort: "high",
};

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
}): string[] {
  const { session, settings } = input;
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
    allowedTools(input.allow).join(","),
    "--model",
    settings.model,
    "--effort",
    settings.effort,
    "--settings",
    JSON.stringify({ advisorModel: settings.advisor }),
  ];
  if (session !== undefined) args.push("--resume", session);
  return args;
}
