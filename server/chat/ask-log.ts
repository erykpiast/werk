// The local ask log: one line per answered question, appended and never rewritten.
// See #chat-ask-log.
import { appendFileSync, mkdirSync } from "node:fs";
import type { ChatPaths } from "./chat-store";

export type AskDecision = "allow" | "always" | "deny" | "answer";

export type AskLine = {
  at: string;
  tool: string;
  call: string;
  reason: string;
  decision: AskDecision;
  /** The rules and folders that an Always allow added. */
  rules: string[];
};

export function appendAsk(paths: ChatPaths, line: AskLine): void {
  mkdirSync(paths.folder, { recursive: true });
  appendFileSync(paths.asks, `${JSON.stringify(line)}\n`);
}
