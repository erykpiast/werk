import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chatPaths, clearSession, readSession, readSettings, writeSession } from "./chat-store";
import { DEFAULT_SETTINGS } from "./launch-args";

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
    expect(readSettings(paths)).toEqual(DEFAULT_SETTINGS);
    mkdirSync(paths.folder, { recursive: true });
    writeFileSync(paths.settings, "{broken");
    expect(readSettings(paths)).toEqual(DEFAULT_SETTINGS);
    writeFileSync(paths.settings, JSON.stringify({ model: "m" }));
    expect(readSettings(paths)).toEqual(DEFAULT_SETTINGS);
    writeFileSync(paths.settings, JSON.stringify({ model: "m", advisor: "a", effort: "low" }));
    expect(readSettings(paths)).toEqual({ model: "m", advisor: "a", effort: "low" });
  });
});
