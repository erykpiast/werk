import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeChatLog, readStored } from "./chat-log";
import { chatPaths } from "./chat-store";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "werk-chat-log-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const stored = (path: string) =>
  readFileSync(path, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));

const said = { speaker: "person", kind: "spoken", text: "hi" } as const;

describe("the chat log", () => {
  test("a fresh agent's lines wait in memory until it names its session", () => {
    const paths = chatPaths(dir, "chat");
    const log = makeChatLog(paths, () => new Date("2026-01-02T03:04:05Z"));
    log.beginAgent();
    log.add(said);
    expect(existsSync(paths.log)).toBe(false);
    log.name("s1");
    log.add({ speaker: "agent", kind: "spoken", text: "hello" });
    expect(stored(paths.log)).toEqual([
      {
        speaker: "person",
        at: "2026-01-02T03:04:05.000Z",
        session: "s1",
        kind: "spoken",
        text: "hi",
      },
      {
        speaker: "agent",
        at: "2026-01-02T03:04:05.000Z",
        session: "s1",
        kind: "spoken",
        text: "hello",
      },
    ]);
  });

  test("an agent that exits before it names a session leaves its lines with an empty session", () => {
    const paths = chatPaths(dir, "chat");
    const log = makeChatLog(paths);
    log.beginAgent();
    log.add(said);
    log.endAgent();
    expect(stored(paths.log).map((l) => l.session)).toEqual([""]);
  });

  test("an agent that is replaced keeps the waiting lines for the next agent", () => {
    const paths = chatPaths(dir, "chat");
    const log = makeChatLog(paths);
    log.beginAgent();
    log.add(said);
    log.endAgent({ keep: true });
    log.beginAgent();
    log.name("s2");
    expect(stored(paths.log).map((l) => l.session)).toEqual(["s2"]);
  });

  test("the shown lines hold spoken text and tool lines, count every line and skip bad ones", () => {
    const paths = chatPaths(dir, "chat");
    const log = makeChatLog(paths);
    log.beginAgent();
    log.name("s1");
    log.add({ speaker: "person", kind: "tooling", text: "[open card]" });
    mkdirSync(paths.folder, { recursive: true });
    appendFileSync(paths.log, "not json\n");
    appendFileSync(
      paths.log,
      `${JSON.stringify({ speaker: "agent", at: "x", session: "s", kind: "mystery", text: "?" })}\n`,
    );
    log.add({ speaker: "agent", kind: "tool call", text: "Bash ls" });
    log.endAgent();
    log.beginAgent();
    log.add(said);
    const shown = log.shown();
    expect(shown.map((l) => [l.n, l.kind, l.text])).toEqual([
      [3, "tool call", "Bash ls"],
      [4, "spoken", "hi"],
    ]);
  });

  test("a log that does not exist shows nothing", () => {
    expect(makeChatLog(chatPaths(dir, "chat")).shown()).toEqual([]);
  });
});

describe("readStored", () => {
  test("keeps the position of an unreadable line and of an unknown kind, and leaves out missing fields", () => {
    const paths = chatPaths(dir, "chat");
    expect(readStored(paths)).toEqual([]);
    mkdirSync(paths.folder, { recursive: true });
    const good = { speaker: "person", at: "t", session: "s", kind: "spoken", text: "hi" } as const;
    appendFileSync(
      paths.log,
      `not json\n${JSON.stringify({ ...good, kind: "mystery" })}\n\n${JSON.stringify({ kind: "spoken", text: "x" })}\n${JSON.stringify(good)}\n`,
    );
    expect(readStored(paths)).toEqual([
      { n: 0 },
      { n: 1 },
      { n: 2, kind: "spoken", text: "x" },
      { n: 3, ...good },
    ]);
  });
});
