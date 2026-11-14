import { describe, expect, test } from "bun:test";
import { foldBoard } from "./fold";
import { loadBoardEventTypes } from "./load-events";
import { isRunning, processAlive, sessionLogPath } from "./running";

await loadBoardEventTypes();

const line = (event: object) => JSON.stringify(event);
const started = line({ type: "session_started", session: "s1", pid: 42, log: "sessions/s1.jsonl" });
const ended = line({ type: "session_ended", session: "s1" });

describe("isRunning", () => {
  test("a start with no end and a live process runs", () => {
    const { board } = foldBoard(started);
    expect(isRunning(board, "s1", () => true)).toBe(true);
  });

  test("a start with no end and a dead process does not run", () => {
    const { board } = foldBoard(started);
    expect(isRunning(board, "s1", () => false)).toBe(false);
  });

  test("an end stops it at once, with the process alive", () => {
    const { board } = foldBoard([started, ended].join("\n"));
    expect(isRunning(board, "s1", () => true)).toBe(false);
  });

  test("an unknown session does not run", () => {
    expect(isRunning(foldBoard("").board, "nope", () => true)).toBe(false);
  });

  test("a process that was killed from outside reads as not running", async () => {
    const proc = Bun.spawn(["sleep", "30"]);
    const { board } = foldBoard(
      line({ type: "session_started", session: "k", pid: proc.pid, log: "l" }),
    );
    expect(isRunning(board, "k")).toBe(true);
    proc.kill("SIGKILL");
    await proc.exited;
    expect(isRunning(board, "k")).toBe(false);
  });
});

test("processAlive sees this process and not a dead one", () => {
  expect(processAlive(process.pid)).toBe(true);
  expect(processAlive(2 ** 22 + 12345)).toBe(false);
});

test("a relative session log is read from the log folder", () => {
  expect(sessionLogPath("/logs", "sessions/a.jsonl")).toBe("/logs/sessions/a.jsonl");
  expect(sessionLogPath("/logs", "/abs/a.jsonl")).toBe("/abs/a.jsonl");
});

test("a command from a tagged session appends events that record the tag", async () => {
  const { mkdtempSync, readFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { openBoard } = await import("./store");
  const dir = mkdtempSync(join(tmpdir(), "werk-tag-"));
  process.env.WERK_SESSION = "s9";
  try {
    const store = await openBoard(dir);
    store.write([{ type: "target_set", path: "/a" }]);
    const written = JSON.parse(readFileSync(store.path, "utf8"));
    expect(written.session).toBe("s9");
    // The store stamps the time of a write, so the board can say how long a ticket has been in its state.
    expect(Number.isNaN(Date.parse(written.at))).toBe(false);
  } finally {
    delete process.env.WERK_SESSION;
    rmSync(dir, { recursive: true, force: true });
  }
});
