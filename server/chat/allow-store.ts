// The local allow file: for each conversation, the rules and folders that Always allow stored.
// See #chat-always-allow.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Grant } from "./ask";
import type { ChatPaths } from "./chat-store";

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

/** The conversation's stored grant. A missing or broken file counts as no choices. */
export function readGrant(paths: ChatPaths, conversation: string): Grant {
  try {
    const file = JSON.parse(readFileSync(paths.allow, "utf8")) as Record<string, unknown>;
    const entry = file[conversation] as { rules?: unknown; dirs?: unknown } | undefined;
    return { rules: strings(entry?.rules), dirs: strings(entry?.dirs) };
  } catch {
    return { rules: [], dirs: [] };
  }
}

/** Adds the grant to the conversation's entry, each rule and folder once. Other entries stay. */
export function addGrant(paths: ChatPaths, conversation: string, grant: Grant): void {
  let file: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(readFileSync(paths.allow, "utf8"));
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) file = parsed;
  } catch {}
  const old = readGrant(paths, conversation);
  const merge = (have: string[], more: string[]) => [...new Set([...have, ...more])];
  file[conversation] = {
    rules: merge(old.rules, grant.rules),
    dirs: merge(old.dirs, grant.dirs),
  };
  mkdirSync(paths.folder, { recursive: true });
  writeFileSync(paths.allow, `${JSON.stringify(file, null, 2)}\n`);
}
