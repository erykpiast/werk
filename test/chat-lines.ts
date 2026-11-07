// Writes a chat log into a fresh project. See #how-test-store.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHAT_FOLDER } from "../server/chat/chat-store";
import { MAP_FOLDER } from "../server/map/store";
import type { Project } from "./project";

/** A line to write: a string is written as it is, an object as one JSON line. */
export type RawLine = string | Record<string, unknown>;

/** A spoken line of the person, with every field a stored line has. */
export const said = (text: string, extra: Record<string, unknown> = {}) => ({
  speaker: "person",
  at: "2026-01-02T03:04:05.000Z",
  session: "s1",
  kind: "spoken",
  text,
  ...extra,
});

export function writeChat(project: Project, lines: RawLine[], name = "chat"): void {
  const folder = join(project.dir, MAP_FOLDER, CHAT_FOLDER);
  mkdirSync(folder, { recursive: true });
  const text = lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n");
  writeFileSync(join(folder, `${name}.jsonl`), `${text}\n`);
}
