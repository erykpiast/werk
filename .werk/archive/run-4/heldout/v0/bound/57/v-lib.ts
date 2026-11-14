import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { post } from "./b-lib.ts";

/** The chat message the page sends, with the token that the page carries. */
export const sendChat = (url: string, text = "hello") => post(url, "/api/chat/send", { text });

/** The id of the process that listens on the port of the server. */
export function listener(url: string): string {
  const port = new URL(url).port;
  return Bun.spawnSync(["lsof", "-ti", `tcp:${port}`, "-sTCP:LISTEN"]).stdout.toString().trim();
}

/** Edits the source of the app copy: the running server reloads it. */
export function editSource(app: string, file: string, from: string, to: string) {
  const path = join(app, file);
  const text = readFileSync(path, "utf8");
  if (!text.includes(from)) throw new Error(`binder error: '${from}' is not in ${file}`);
  writeFileSync(path, text.replace(from, to));
}
