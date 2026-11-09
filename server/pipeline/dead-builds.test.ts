import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openBoard } from "../board/store";
import { countedPasses } from "./cap-counter";
import { deadBuilds, recoverDeadBuilds, type StartBuild } from "./dead-builds";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function boardWithBuild(pid: number) {
  const dir = mkdtempSync(join(tmpdir(), "werk-dead-"));
  dirs.push(dir);
  const board = await openBoard(dir);
  board.write([
    { type: "ticket_planned", id: "app/1", title: "T" },
    { type: "build_started", build: "b1", id: "app/1", pid, cap: 4, stamp: { commit: "abc" } },
    { type: "ticket_moved", id: "app/1", to: "building", reason: "build b1" },
  ]);
  return { dir, board };
}

function recorder() {
  const calls: unknown[][] = [];
  const start: StartBuild = (...args) => {
    calls.push(args);
    return { exited: new Promise(() => {}) };
  };
  return { calls, start };
}

test("a build with no end and a gone process is dead; a live one is not", async () => {
  const { board } = await boardWithBuild(99);
  expect(deadBuilds(board.read().board, () => false).map((d) => d.build)).toEqual(["b1"]);
  expect(deadBuilds(board.read().board, () => true)).toEqual([]);
});

test("a dead build ends died, records a free red pass and restarts under the same build id", async () => {
  const { dir, board } = await boardWithBuild(99);
  const { calls, start } = recorder();
  expect(await recoverDeadBuilds(dir, { start, alive: () => false })).toEqual(["b1"]);
  expect(calls).toEqual([[dir, "app/1", 4, "b1"]]);
  const folded = board.read().board;
  expect(folded.builds?.b1?.ended).toBe("died");
  expect(folded.builds?.b1?.passes).toBe(1);
  const [pass] = folded.passLog ?? [];
  expect(pass).toMatchObject({ build: "b1", result: "red", class: "dead" });
  expect(countedPasses(folded.passLog ?? [])).toEqual([]);
  expect(folded.tickets.get("app/1")?.column).toBe("building");
});

test("the fresh start keeps the build id, the cap and the passes", async () => {
  const { dir, board } = await boardWithBuild(99);
  await recoverDeadBuilds(dir, { start: recorder().start, alive: () => false });
  board.write([
    { type: "build_started", build: "b1", id: "app/1", pid: 123, cap: 9, stamp: { commit: "abc" } },
  ]);
  const folded = board.read();
  expect(folded.setAside).toEqual([]);
  expect(folded.board.builds?.b1).toMatchObject({ pid: 123, cap: 4, passes: 1 });
  expect(folded.board.builds?.b1?.ended).toBeUndefined();
});

test("a build whose process is alive is left alone", async () => {
  const { dir, board } = await boardWithBuild(process.pid);
  const { calls, start } = recorder();
  expect(await recoverDeadBuilds(dir, { start })).toEqual([]);
  expect(calls).toEqual([]);
  expect(board.read().board.builds?.b1?.ended).toBeUndefined();
});

test("a build that dies on every pass stops at the free-pass ceiling and leaves building", async () => {
  const { dir, board } = await boardWithBuild(99);
  const { calls, start } = recorder();
  for (let pass = 2; pass <= 6; pass += 1) {
    await recoverDeadBuilds(dir, { start, alive: () => false });
    board.write([
      { type: "build_started", build: "b1", id: "app/1", pid: 99, cap: 4, stamp: { commit: "a" } },
    ]);
  }
  expect(calls).toHaveLength(5);
  await recoverDeadBuilds(dir, { start, alive: () => false });
  expect(calls).toHaveLength(5);
  const folded = board.read().board;
  expect(folded.builds?.b1?.ended).toBe("died");
  expect(folded.tickets.get("app/1")?.column).toBe("ready");
});
