import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  chatPaths,
  clearSession,
  readSession,
  readSettings,
  readStored,
  writeSession,
  writeStored,
} from "./chat-store";
import { defaultChatSettings, OPUS, SONNET } from "./model";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "werk-chat-store-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("the files of a conversation", () => {
  test("a name that could point outside the folder is refused before any file is read", () => {
    for (const name of ["", ".hidden", "../x", "a/b", "a b", "a\\b"]) {
      expect(() => chatPaths(dir, name)).toThrow("not a conversation name");
    }
    expect(chatPaths(dir, "chat").log).toBe(join(dir, "chat", "chat.jsonl"));
    expect(() => chatPaths(dir, "my-chat_1.v2")).not.toThrow();
  });

  test("the session id is stored, read back and cleared", () => {
    const paths = chatPaths(dir, "chat");
    expect(readSession(paths)).toBeUndefined();
    writeSession(paths, "abc-1");
    expect(readSession(paths)).toBe("abc-1");
    clearSession(paths);
    expect(readSession(paths)).toBeUndefined();
    writeSession(paths, "");
    expect(readSession(paths)).toBeUndefined();
  });

  test("a missing or broken settings file means the defaults", () => {
    const paths = chatPaths(dir, "chat");
    expect(readSettings(paths)).toEqual(defaultChatSettings());
    mkdirSync(paths.folder, { recursive: true });
    writeFileSync(paths.settings, "{broken");
    expect(readSettings(paths)).toEqual(defaultChatSettings());
    writeFileSync(paths.settings, JSON.stringify({ model: OPUS }));
    expect(readSettings(paths)).toEqual(defaultChatSettings());
    writeFileSync(paths.settings, JSON.stringify({ model: "m", advisor: "a", effort: "low" }));
    expect(readSettings(paths)).toEqual(defaultChatSettings());
  });

  test("the settings, the fill and the first shown line come back as saved", () => {
    const paths = chatPaths(dir, "chat");
    const settings = { model: OPUS, advisor: "", effort: "max", used: 70_000, window: 200_000 };
    writeStored(paths, { settings, from: 4 });
    expect(readStored(paths)).toEqual({ settings, from: 4 });
  });

  test("a file without a fill counts the window of its model", () => {
    const paths = chatPaths(dir, "chat");
    mkdirSync(paths.folder, { recursive: true });
    writeFileSync(paths.settings, JSON.stringify({ model: SONNET, advisor: OPUS, effort: "low" }));
    expect(readSettings(paths)).toEqual({
      model: SONNET,
      advisor: OPUS,
      effort: "low",
      used: 0,
      window: 1_000_000,
    });
  });
});
