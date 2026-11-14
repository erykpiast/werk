// Held-out steps of build/20: a build whose process died is restarted from its branch as a free pass.
// Real `werk build` processes are killed, and a real server reads the board.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { foldBoard } from "../server/board/fold";
import { loadBoardEventTypes } from "../server/board/load-events";
import {
  alive,
  boardEvents,
  cleanup,
  code,
  ends,
  git,
  launches,
  GREEN,

  passes,
  project,
  reap,
  sleep,
  startBuild,
  startServer,
  starts,
  stays,
  until,
  writeScript,
  type Ctx,
} from "./lib20b";

setDefaultTimeout(240000);
await loadBoardEventTypes();
const ctxs: Ctx[] = [];
afterAll(() => {
  for (const c of ctxs) reap(c);
  cleanup();
});

const BRANCH = "werk-ticket/app/1";
const builderSessions = (c: Ctx) => {
  try {
    return launches(c).filter((l) => l.type === "launch" && l.role === "builder");
  } catch {
    return [];
  }
};
const builderMessages = (c: Ctx) =>
  launches(c)
    .filter((l) => l.type === "message" && l.role === "builder")
    .map((l) => l.text as string);

/** Waits until the build sits in a pass that it will not leave: `n` builder sessions have started. */
const inPass = (c: Ctx, n: number) =>
  until(`builder session ${n}`, () => builderSessions(c).length >= n);
const buildPid = (c: Ctx) => starts(c).at(-1)?.pid as number;
const foldedDead = (c: Ctx) =>
  (foldBoard(readFileSync(`${c.map}/board.jsonl`, "utf8")).board.passLog ?? []).filter(
    (p: any) => p.class === "dead",
  ) as any[];
const kill = (pid: number) => process.kill(pid, "SIGKILL");
// A pass that records the commit its worktree starts from, then stays until a test kills the build.
const headAndStay = () => [{ run: { command: "git rev-parse HEAD" } }, { sleep: 300000 }];
const headsSeen = (c: Ctx) =>
  launches(c)
    .filter((l) => l.role === "builder" && typeof l.out === "string" && l.command === "git rev-parse HEAD")
    .map((l) => (l.out as string).trim());

/**
 * A build of app/1 that a person started and killed after its first pass, so that the board has its
 * start and no end. The server that starts afterwards finds it and runs the new pass itself.
 */
async function deadBuildThenServer(c: Ctx) {
  const build = startBuild(c, "5");
  await inPass(c, 2);
  const tip = git(c.target, "rev-parse", BRANCH).trim();
  const first = starts(c)[0];
  kill(first.pid);
  await build.exited;
  return { tip, first };
}

describe("build/20", () => {
  // The server runs the builds it restarts, so a kill of one of them is seen while it runs.
  test("20.1 a build process killed while the server runs is restarted", async () => {
    const c = await project("b20-1", [code(1), stays(), headAndStay(), headAndStay(), headAndStay()]);
    ctxs.push(c);
    const { tip, first } = await deadBuildThenServer(c);
    const server = await startServer(c);
    try {
      await until("server runs the build", () => starts(c).length >= 2 && builderSessions(c).length >= 3, 40000);
      expect(starts(c)[0].cap).toBe(5);
      const running = starts(c)[1];
      expect(alive(running.pid)).toBe(true);
      kill(running.pid);
      // The board shows the build ended "died", and a new start of the same build id.
      await until("second end", () => ends(c).length >= 2, 30000);
      expect(ends(c)[1].result).toBe("died");
      expect(ends(c)[1].build).toBe(first.build);
      await until("third start", () => starts(c).length >= 3, 30000);
      const third = starts(c)[2];
      expect(third.build).toBe(first.build);
      expect(third.pid).not.toBe(running.pid);
      const dead = passes(c).filter((p) => p.class === "dead");
      expect(dead).toHaveLength(2);
      for (const p of dead) {
        expect(p.result).toBe("red");
        expect(p.wallMs).toBe(0);
        expect(p.cost).toBe(0);
      }
      // The pipeline view reads the pass records of the board: the dead passes are red, free and zero.
      expect(foldedDead(c)).toHaveLength(2);
      for (const p of foldedDead(c)) expect(p).toMatchObject({ result: "red", class: "dead" });
      // The new pass works from the last commit of the branch and its brief names the death.
      await until("fourth builder", () => builderSessions(c).length >= 4 && headsSeen(c).length >= 2, 40000);
      expect(headsSeen(c).at(-1)).toBe(tip);
      expect(git(c.target, "rev-parse", BRANCH).trim()).toBe(tip);
      const brief = builderMessages(c).at(-1) as string;
      expect(brief).toContain("died");
    } finally {
      await server.stop();
    }
  });

  test("20.2 a dead build found at server start is restarted from its branch", async () => {
    const c = await project("b20-2", [code(1), stays(), headAndStay()]);
    ctxs.push(c);
    const { tip, first } = await deadBuildThenServer(c);
    expect(ends(c)).toHaveLength(0);
    const obligations = () =>
      readFileSync(`${c.map}/log.jsonl`, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l: string) => JSON.parse(l))
        .filter((e: any) => e.type === "obligation_opened");
    const before = obligations();
    expect(before).toHaveLength(1);
    const server = await startServer(c);
    try {
      await until("died", () => ends(c).find((e) => e.build === first.build), 30000);
      expect(ends(c)[0].result).toBe("died");
      await until("new start", () => starts(c).length >= 2, 30000);
      const second = starts(c)[1];
      expect(second.build).toBe(first.build);
      // Same card obligation: the restart opened no other.
      expect(obligations()).toEqual(before);
      await until("third builder", () => headsSeen(c).length >= 1, 40000);
      expect(headsSeen(c)[0]).toBe(tip);
      await server.stop();
      await sleep(1500);
      expect(alive(second.pid)).toBe(true);
      expect(ends(c)).toHaveLength(1);
    } finally {
      await server.stop();
    }
  });

  test("20.3 a build whose process is alive is left alone at server start", async () => {
    const c = await project("b20-3", [stays(), stays()]);
    ctxs.push(c);
    const build = startBuild(c, "5");
    await inPass(c, 1);
    const first = starts(c)[0];
    const server = await startServer(c);
    try {
      await sleep(4000);
      expect(ends(c)).toHaveLength(0);
      expect(starts(c)).toHaveLength(1);
      expect(alive(first.pid)).toBe(true);
      expect(build.exitCode).toBeNull();
    } finally {
      await server.stop();
      kill(first.pid);
    }
  });

  test("20.4 a death is a free pass that does not raise the cap count", async () => {
    const c = await project("b20-4", [code(1), code(2), ...Array.from({ length: 10 }, stays)]);
    ctxs.push(c);
    const counted = () =>
      passes(c).filter((p) => p.result === "red" && ["code", "judge", "looping"].includes(p.class)).length;
    const build = startBuild(c, "5");
    await inPass(c, 3);
    expect(counted()).toBe(2);
    const first = starts(c)[0];
    kill(first.pid);
    await build.exited;
    const server = await startServer(c);
    try {
      await until("restart", () => starts(c).length >= 2, 30000);
      expect(ends(c)[0].result).toBe("died");
      expect(counted()).toBe(2);
      expect(starts(c)[1].cap).toBe(5);
      expect(passes(c).filter((p) => p.class === "dead")).toHaveLength(1);
      expect(foldedDead(c)).toHaveLength(1);
      expect(foldedDead(c)[0]).toMatchObject({ result: "red", class: "dead" });
      // The next five fresh passes each die too, killed from outside while the server runs.
      for (let n = 2; n <= 6; n++) {
        await until(`pass ${n + 2}`, () => starts(c).length === n && builderSessions(c).length >= n + 2, 40000);
        kill(buildPid(c));
        await until(`end ${n}`, () => ends(c).length >= n, 30000);
      }
      await sleep(4000);
      expect(starts(c)).toHaveLength(6);
      expect(ends(c)).toHaveLength(6);
      expect(ends(c).every((e) => e.result === "died")).toBe(true);
      expect(passes(c).filter((p) => p.class === "dead")).toHaveLength(6);
      expect(ends(c)[5].reason).toContain("free-pass ceiling");
      expect(counted()).toBe(2);
    } finally {
      await server.stop();
    }
  });
});
