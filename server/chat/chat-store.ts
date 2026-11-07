// The files of one conversation, beside the map's log and outside version control.
// See #chat-log, #chat-resume, #chat-model-persist and #v0-chat-name.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SETTINGS, type Settings } from "./launch-args";

/** The one conversation of a v0 project. */
export const CHAT_NAME = "chat";
export const CHAT_FOLDER = "chat";

const NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/** True for letters, digits, dots, dashes and underscores, with no leading dot. */
export function isConversationName(name: string): boolean {
  return NAME.test(name);
}

export type ChatPaths = { folder: string; log: string; session: string; settings: string };

/** The paths of a conversation. A name that could point outside the folder is refused first. */
export function chatPaths(mapDir: string, name: string): ChatPaths {
  if (!isConversationName(name))
    throw new Error(`not a conversation name: ${JSON.stringify(name)}`);
  const folder = join(mapDir, CHAT_FOLDER);
  return {
    folder,
    log: join(folder, `${name}.jsonl`),
    session: join(folder, `${name}.session`),
    settings: join(folder, `${name}.settings.json`),
  };
}

/** The stored session id, or undefined when none is stored. */
export function readSession(paths: ChatPaths): string | undefined {
  if (!existsSync(paths.session)) return undefined;
  const id = readFileSync(paths.session, "utf8").trim();
  return id === "" ? undefined : id;
}

export function writeSession(paths: ChatPaths, id: string): void {
  mkdirSync(paths.folder, { recursive: true });
  writeFileSync(paths.session, `${id}\n`);
}

export function clearSession(paths: ChatPaths): void {
  rmSync(paths.session, { force: true });
}

/** The saved settings. A missing or broken file means the defaults. */
export function readSettings(paths: ChatPaths): Settings {
  try {
    const value = JSON.parse(readFileSync(paths.settings, "utf8")) as Partial<Settings>;
    const { model, advisor, effort } = value;
    if (typeof model === "string" && typeof advisor === "string" && typeof effort === "string") {
      return { model, advisor, effort };
    }
  } catch {}
  return DEFAULT_SETTINGS;
}
