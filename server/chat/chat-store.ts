// The files of one conversation, beside the map's log and outside version control.
// See #chat-log, #chat-resume, #chat-model-persist and #v0-chat-name.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type ChatSettings, defaultChatSettings, defaultWindow, isEffort, pairOf } from "./model";

/** The one conversation of a v0 project. */
export const CHAT_NAME = "chat";
export const CHAT_FOLDER = "chat";

const NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/** True for letters, digits, dots, dashes and underscores, with no leading dot. */
export function isConversationName(name: string): boolean {
  return NAME.test(name);
}

export type ChatPaths = {
  folder: string;
  log: string;
  session: string;
  settings: string;
  /** The allow file of every conversation: one entry each. See #chat-always-allow. */
  allow: string;
  /** The ask log of every conversation. See #chat-ask-log. */
  asks: string;
};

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
    allow: join(folder, "allow.json"),
    asks: join(folder, "asks.jsonl"),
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

export type Stored = { settings: ChatSettings; from: number };

const nonNegative = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;

/**
 * The saved settings and the position of the first line that the pane shows. A missing or broken
 * file means the defaults and every line.
 */
export function readStored(paths: ChatPaths): Stored {
  try {
    const value = JSON.parse(readFileSync(paths.settings, "utf8")) as Record<string, unknown>;
    const pair = pairOf(value.model, value.advisor === "" ? undefined : value.advisor);
    if (pair && isEffort(value.effort)) {
      return {
        settings: {
          ...pair,
          effort: value.effort,
          used: nonNegative(value.used) ?? 0,
          window: nonNegative(value.window) || defaultWindow(pair.model),
        },
        from: nonNegative(value.from) ?? 0,
      };
    }
  } catch {}
  return { settings: defaultChatSettings(), from: 0 };
}

/** The saved settings. A missing or broken file means the defaults. */
export function readSettings(paths: ChatPaths): ChatSettings {
  return readStored(paths).settings;
}

export function writeStored(paths: ChatPaths, stored: Stored): void {
  mkdirSync(paths.folder, { recursive: true });
  writeFileSync(paths.settings, `${JSON.stringify({ ...stored.settings, from: stored.from })}\n`);
}
