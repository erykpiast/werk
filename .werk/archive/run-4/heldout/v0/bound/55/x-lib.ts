import { readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { CHECKOUT, post } from "./b-lib.ts";

/** The environment of a server whose agents are the scripted fake, with one chat reply per message. */
export function agentEnv(home: { dir: string; env: Record<string, string> }, reply = "Check ui-render."): Record<string, string> {
  const script = join(home.dir, "fake-script.json");
  const event = (text: string) => ({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } });
  const result = { type: "result", subtype: "success", is_error: false, result: reply };
  writeFileSync(script, JSON.stringify({ roles: { chat: { replies: [[{ event: event(reply) }, { event: result }], [{ event: event(reply) }, { event: result }]] } } }));
  return { ...home.env, WERK_FAKE_SCRIPT: script, PATH: `${join(CHECKOUT, "tests/fake-agent/bin")}${delimiter}${process.env.PATH ?? ""}` };
}

/** The chat message that the page sends, with the token that the page carries. */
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
