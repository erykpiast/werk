// Held-out steps 01.3, 18.5, 19.3 and 21.3, bound on a later merge. Real werk processes with the scripted agent.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openBoard } from "../server/board/store";
import { loadBoardEventTypes } from "../server/board/load-events";
import { loadEventTypes } from "../server/map/load-events";
import { boardEvents, cleanup, edit, main, okReply, pipelineEvents, setup, type Ctx } from "./lib-bind";
import { endedOutsideCode } from "../server/pipeline/outside-code";
import { agents, boardNow, makesFile, runToEnd, sleeps, spawnRun, ticketText, until } from "./lib27";
import { FAILS, arbiterSteps, boardNow as boardNow21, build, causeCmd, graderTexts, json, passes, project, reply, script } from "./lib21";

setDefaultTimeout(240000);
await loadBoardEventTypes();
await loadEventTypes();
afterAll(cleanup);

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** A project with tickets "Alpha" (app/1) and "Beta" (app/2) with their own titles. */
async function twoTickets(prefix: string, makefile: string, builder: object[]) {
  const c = await setup(prefix, { tickets: [], makefile });
  agents(c, builder);
  const board = await openBoard(c.map);
  const folder = join(c.map, "plans", "app", "tickets");
  mkdirSync(folder, { recursive: true });
  const names = ["Alpha", "Beta"];
  for (const [i, name] of names.entries()) {
    board.write([{ type: "ticket_planned", id: `app/${i + 1}`, title: name }]);
    writeFileSync(join(folder, `0${i + 1}-ticket.md`), ticketText({ touches: name.toLowerCase() }).replace("A ticket", name));
  }
  return c;
}

describe("late binds", () => {
  test("01.3 a read of the main line that fails under load is a git failure, not a missing branch", async () => {
    // Covered by bind01.test.ts with the same fake git; here the run is a fresh one.
    const { chmodSync, mkdtempSync, realpathSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const c = await setup("l01");
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-l01git-")));
    const real = Bun.which("git") as string;
    writeFileSync(
      join(dir, "git"),
      `#!/bin/sh
here=$(pwd -P)
if [ "$here" = "$FG_TARGET" ] && [ "$1" = rev-parse ]; then
  echo "fatal: Unable to create '$FG_TARGET/.git/index.lock': File exists." >&2
  echo "Another git process seems to be running in this repository." >&2
  exit 128
fi
exec "$FG_REAL" "$@"
`,
    );
    chmodSync(join(dir, "git"), 0o755);
    const r = Bun.spawnSync([process.execPath, main, "build", "app/1"], {
      cwd: c.dir,
      env: { ...c.env, PATH: `${dir}:${c.env.PATH}`, FG_TARGET: c.target, FG_REAL: real, WERK_GIT_RETRIES: "2" },
    });
    const text = r.stdout.toString() + r.stderr.toString();
    expect(r.exitCode).not.toBe(0);
    expect(text).toMatch(/git failed/i);
    expect(text).not.toMatch(/no such branch|no main line|missing branch|has no main/i);
    const ended = boardEvents(c).find((e) => e.type === "build_ended") as Record<string, any>;
    expect(ended, text).toBeDefined();
    // The run reads this end as outside the code: it waits for a healthy machine and builds again.
    expect(endedOutsideCode(ended.result, ended.reason)).toBe(true);
  });

  test("18.5 the pipeline log counts each base check once for the digest", async () => {
    const red = `test:\n\t@echo "(fail) checkout totals"; exit 1\n`;
    const c = await twoTickets("l18", red, makesFile);
    const r = await runToEnd(c, ["run", "app", "--budget", "0.2"], { WERK_BUILD_PARALLEL: "2" });
    const mainSteps = pipelineEvents(c).filter((e) => String(e.run).startsWith("main-") && String(e.stepId).startsWith("main-"));
    const started = mainSteps.filter((e) => e.type === "step_started");
    const ended = mainSteps.filter((e) => e.type === "step_ended");
    expect(started, r.out + r.err).toHaveLength(1);
    expect(ended).toHaveLength(1);
    expect(String(started[0].step)).toContain("main-line check test");
    expect(ended[0].stepId).toBe(started[0].stepId);
    expect(ended[0].result).toBe("red");
    expect(r.out).toContain("main line red: 1 of 1 checks");
  });

  test("19.3 another building ticket keeps building when one ticket is archived", async () => {
    const c = await twoTickets("l19", "test:\n\t@ls *.txt >/dev/null 2>&1\n", sleeps);
    const p = spawnRun(c, ["run", "app"], { WERK_BUILD_PARALLEL: "2" });
    const sessions = () => boardEvents(c).filter((e) => e.type === "session_started");
    try {
      await until("both building", () => sessions().length >= 2);
      // The session records name no ticket: match each builder's folder with the worktree of a ticket branch.
      const cwdOf = (pid: number) => (Bun.spawnSync(["lsof", "-a", "-p", String(pid), "-d", "cwd", "-Fn"]).stdout.toString().match(/^n(.*)$/m)?.[1] ?? "").replace(/^\/private/, "");
      const trees = Bun.spawnSync(["git", "worktree", "list", "--porcelain"], { cwd: c.target }).stdout.toString().split("\n\n");
      const pathOf = (id: string) => trees.find((t) => t.includes(`branch refs/heads/werk-ticket/${id}`))?.match(/^worktree (.*)$/m)?.[1]?.replace(/^\/private/, "");
      const pidOf = (id: string) => sessions().find((e) => cwdOf(e.pid) === pathOf(id))?.pid as number;
      const alpha = pidOf("app/1");
      const beta = pidOf("app/2");
      expect(alpha, sessions().map((e) => `${e.pid}:${cwdOf(e.pid)}`).join(" | ")).not.toBe(beta);
      expect(alive(alpha) && alive(beta), JSON.stringify(sessions())).toBe(true);
      const mark = boardEvents(c).length;
      const a = Bun.spawnSync([process.execPath, main, "ticket", "archive", "app/1", "--reason", "stop"], { cwd: c.dir, env: c.env });
      expect(a.exitCode).toBe(0);
      await until("alpha agent gone", () => !alive(alpha), 10000);
      await Bun.sleep(2500);
      const after = boardEvents(c).slice(mark);
      const b = boardNow(c);
      const builds = Object.values(b.builds ?? {}) as any[];
      expect(after.some((e) => e.type === "build_ended" && e.result === "archived")).toBe(true);
      expect(builds.filter((x) => x.ended === undefined)).toHaveLength(1);
      expect(after.some((e) => e.type === "ticket_moved" && e.to === "merging" && e.id === "app/1")).toBe(false);
      expect(alive(beta)).toBe(true);
      expect(b.tickets.get("app/2")?.column).toBe("building");
      expect(after.some((e) => e.type === "ticket_moved" && e.to === "ready")).toBe(false);
      expect(after.some((e) => e.type === "build_ended" && e.id === "app/2")).toBe(false);
      expect(p.exitCode).toBeNull();
      expect(boardEvents(c).some((e) => e.type === "run_ended")).toBe(false);
    } finally {
      p.kill("SIGTERM");
      await p.exited;
    }
  });

  test("21.3 a finding that the builder disputes twice is waived and no longer fails the ticket", async () => {
    const c = await project("l21", {
      builder: [
        reply(edit("ok.txt", "yes\n")),
        reply({ run: { command: causeCmd("false finding") } }),
        reply(edit("two.txt", "2\n")),
      ],
      grader: [FAILS, FAILS, FAILS, FAILS],
      arbiter: [json({ ruling: "waive", reason: "the criterion asks for no such test" })],
    });
    const r = build(c, "5");
    expect(r.code, r.err + r.out).toBe(0);
    expect(arbiterSteps(c).map((s) => s.cause)).toEqual(["dispute"]);
    expect(boardEvents(c).find((e) => e.type === "ruling_recorded")).toMatchObject({ line: "c1", ruling: "waive", reason: "the criterion asks for no such test" });
    expect(boardNow21(c).rulings?.[0]).toMatchObject({ ticket: "app/1", line: "c1", ruling: "waive" });
    const [, second] = passes(c);
    expect(second.result).toBe("green");
    expect(second.grade.lines.find((l: any) => l.id === "c1")).toMatchObject({ pass: true });
    // A later build of the ticket: the grader fails c1 again; it does not fail the ticket.
    const before = graderTexts(c).length;
    (await openBoard(c.map)).write([{ type: "ticket_moved", id: "app/1", to: "ready", reason: "build again" }]);
    const again = build(c, "5");
    expect(again.code, again.err + again.out).toBe(0);
    expect(graderTexts(c).slice(before)[0]).toContain("waive");
    expect(passes(c).at(-1)?.result).toBe("green");
    // The digest of a run lists the ruling.
    const d = await twoTickets("l21d", "test:\n\t@ls *.txt >/dev/null 2>&1\n", makesFile);
    script(d, {
      builder: [reply({ run: { command: 'touch "$(basename "$PWD").txt"' } }), reply({ run: { command: 'touch "$(basename "$PWD").txt"' } }, { run: { command: causeCmd("false finding") } }), reply({ run: { command: 'touch "$(basename "$PWD").txt"' } })],
      grader: [FAILS, FAILS, FAILS, FAILS, FAILS, FAILS],
      arbiter: [json({ ruling: "waive", reason: "the criterion asks for no such test" })],
    });
    const run = await runToEnd(d, ["run", "app"], { WERK_BUILD_PARALLEL: "1" });
    expect(run.out + JSON.stringify(boardEvents(d).find((e) => e.type === "run_ended"))).toContain("the criterion asks for no such test");
  });
});
