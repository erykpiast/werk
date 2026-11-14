import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { foldBoard } from "../server/board/fold";
import { loadBoardEventTypes } from "../server/board/load-events";
import { isRunning } from "../server/board/running";
import { foldPipeline } from "../server/pipeline/fold";
import { runAgent } from "../server/agent/runner";

setDefaultTimeout(60000);
const base = process.env.WERK_BASE as string;
const fakeBin = join(import.meta.dirname, "..", "test", "fake-bin");
const real = { WERK_LOG: "/real/log.jsonl", WERK_BOARD: "/real/board.jsonl", WERK_PIPELINE: "/real/pipeline.jsonl" };
const result = { type: "result", total_cost_usd: 0.5, usage: { input_tokens: 10, output_tokens: 20 } };

type Ctx = { dir: string; map: string; script: string };
async function withProject(roles: Record<string, unknown>, f: (c: Ctx) => Promise<void>) {
  await loadBoardEventTypes();
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-ar-"));
  try {
    cpSync(base, dir, { recursive: true });
    const script = join(dir, "..", `${dir.split("/").pop()}.script.json`);
    writeFileSync(script, JSON.stringify({ roles }));
    await f({ dir, map: join(dir, ".werk"), script });
    rmSync(script, { force: true });
    rmSync(`${script}.launches.jsonl`, { force: true });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const okReply = [[{ event: { type: "assistant", text: "hi" } }, { event: result }]];
const run = (c: Ctx, role: "builder" | "grader" | "binder" | "reviewer", extra = {}) =>
  runAgent({
    role,
    cwd: c.dir,
    prompt: "go",
    run: "r1",
    mapDir: c.map,
    baseEnv: { PATH: `${fakeBin}:${process.env.PATH}`, WERK_AGENT_SCRIPT: c.script, ...real },
    ...extra,
  } as never);
const records = (c: Ctx) =>
  readFileSync(`${c.script}.launches.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const launches = (c: Ctx) => records(c).filter((r) => r.type === "launch");
const arg = (args: string[], name: string) => args[args.indexOf(name) + 1];
const READ_ONLY = "Read,Grep,Glob,Bash(git diff:*),Bash(git log:*),Bash(git show:*)";

describe("08.1", () => {
  test("builder and grader launch records, scratch map gone", async () =>
    withProject({ builder: { replies: okReply }, grader: { replies: okReply } }, async (c) => {
      const b = await run(c, "builder");
      const [bl] = launches(c);
      expect(bl.env.WERK_AGENT_ROLE).toBe("builder");
      expect(bl.env.WERK_SESSION).toBe(b.session);
      expect(bl.env.WERK_SESSION).toBeTruthy();
      for (const [k, v] of Object.entries(real)) expect(bl.env[k]).toBe(v);
      const scratch = bl.env.WERK_SCRATCH_MAP as string;
      expect(scratch).toBeTruthy();
      expect(scratch).not.toBe(c.map);
      expect(Object.values(real)).not.toContain(scratch);
      expect(bl.args).toContain("--append-system-prompt");
      expect(existsSync(scratch)).toBe(false);
      const g = await run(c, "grader");
      const gl = launches(c)[1];
      expect(gl.env.WERK_AGENT_ROLE).toBe("grader");
      expect(gl.env.WERK_SESSION).toBe(g.session);
      expect(g.session).not.toBe(b.session);
      expect(arg(gl.args, "--allowedTools")).toBe(READ_ONLY);
      expect(gl.args).not.toContain("--append-system-prompt");
      expect(gl.args).not.toContain("--agents");
    }));

  test("the scratch map exists and is empty while the builder runs", async () =>
    withProject(
      { builder: { replies: [[{ run: { command: 'ls -A "$WERK_SCRATCH_MAP" | wc -l; cat "$WERK_SCRATCH_MAP/log.jsonl" | wc -c' } }, { event: result }]] } },
      async (c) => {
        await run(c, "builder");
        const ran = records(c).find((r) => r.type === "run");
        const [files, bytes] = ran.out.trim().split("\n").map((s: string) => Number(s.trim()));
        expect(ran.code).toBe(0);
        expect(bytes).toBe(0);
        expect(files).toBeLessThanOrEqual(1);
      },
    ));
});

describe("08.2", () => {
  test("binder gets no project setting and no instructions; reviewer gets the judge tools", async () =>
    withProject({ binder: { replies: okReply }, reviewer: { replies: okReply } }, async (c) => {
      const b = await run(c, "binder");
      const bl = launches(c)[0];
      expect(bl.env.WERK_AGENT_ROLE).toBe("binder");
      expect(bl.env.WERK_SESSION).toBe(b.session);
      for (const k of ["WERK_LOG", "WERK_BOARD", "WERK_PIPELINE", "WERK_SCRATCH_MAP"]) expect(bl.env[k]).toBeUndefined();
      expect(bl.args).not.toContain("--append-system-prompt");
      expect(bl.args).not.toContain("--agents");
      await run(c, "reviewer");
      const rl = launches(c)[1];
      expect(rl.env.WERK_AGENT_ROLE).toBe("reviewer");
      expect(arg(rl.args, "--allowedTools")).toBe(READ_ONLY);
      expect(rl.args).not.toContain("--append-system-prompt");
      expect(rl.args).not.toContain("--agents");
    }));
});

describe("08.3", () => {
  test("a grader launch cannot edit or ask; it returns its scores", async () =>
    withProject({ grader: { replies: okReply } }, async (c) => {
      const file = join(c.dir, "a.test.ts");
      writeFileSync(file, "original\n");
      const r = await run(c, "grader");
      const { args } = launches(c)[0];
      // The runtime offers only the listed tools: no Edit, no Write, and no ask for more.
      const offered = arg(args, "--tools").split(",");
      expect(offered).not.toContain("Edit");
      expect(offered).not.toContain("Write");
      expect(arg(args, "--permission-mode")).toBe("dontAsk");
      expect(readFileSync(file, "utf8")).toBe("original\n");
      expect(readFileSync(r.logPath, "utf8")).not.toContain("control_request");
      expect(readFileSync(r.logPath, "utf8")).toContain('\\"type\\":\\"result\\"');
      expect(r.exit.code).toBe(0);
    }));
});

describe("08.4", () => {
  test("a builder killed from outside has no end event and does not read as running", async () => {
    await loadBoardEventTypes();
    const dir = mkdtempSync(join(tmpdir(), "werk-heldout-ar-"));
    const script = join(dir, "script.json");
    try {
      cpSync(base, join(dir, "p"), { recursive: true });
      const map = join(dir, "p", ".werk");
      // a builder that waits for input forever: no reply, so it stays alive
      writeFileSync(script, JSON.stringify({ roles: { builder: { replies: [[{ event: { type: "assistant" } }]] } } }));
      const sleeper = Bun.spawn(["sh", "-c", "sleep 60"]);
      const { openBoard } = await import("../server/board/store");
      const board = await openBoard(map);
      board.write([{ type: "session_started", session: "b-1", pid: sleeper.pid, log: "sessions/b-1.jsonl", at: new Date().toISOString() }]);
      expect(isRunning(board.read().board, "b-1")).toBe(true);
      sleeper.kill("SIGKILL");
      await sleeper.exited;
      expect(readFileSync(join(map, "board.jsonl"), "utf8")).not.toContain("session_ended");
      expect(foldBoard(readFileSync(join(map, "board.jsonl"), "utf8")).board.sessions?.["b-1"]?.ended).toBe(false);
      expect(isRunning(board.read().board, "b-1")).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("08.5", () => {
  test("board events, timed session log, pipeline log cost, session tag on appended events", async () =>
    withProject(
      {
        builder: {
          replies: [[{ run: { command: 'werk add tagged --title "A choice about tagging" --why "because" --status open --who me' } }, { event: { type: "assistant", text: "hi" } }, { event: result }]],
        },
      },
      async (c) => {
        const r = await run(c, "builder");
        const ran = records(c).find((x) => x.type === "run");
        expect(ran.code, ran.err + ran.out).toBe(0);
        const boardText = readFileSync(join(c.map, "board.jsonl"), "utf8");
        const events = boardText.trim().split("\n").map((l) => JSON.parse(l));
        expect(events.map((e) => e.type)).toEqual(["session_started", "session_ended"]);
        expect(events[0].pid).toBeGreaterThan(0);
        expect(events[0].log).toBe(`sessions/${r.session}.jsonl`);
        const lines = readFileSync(r.logPath, "utf8").trim().split("\n").map((l) => JSON.parse(l));
        expect(lines).toHaveLength(2);
        for (const l of lines) expect(Number.isNaN(Date.parse(l.at))).toBe(false);
        const { steps, setAside } = foldPipeline(readFileSync(join(c.map, "pipeline.jsonl"), "utf8"));
        expect(setAside).toEqual([]);
        expect(steps).toHaveLength(1);
        expect(steps[0]).toMatchObject({ stepId: r.session, run: "r1" });
        expect(steps[0]?.cost?.usd).toBe(0.5);
        const log = readFileSync(join(c.map, "log.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
        const added = log.filter((e) => e.type !== undefined && JSON.stringify(e).includes("tagged"));
        expect(added.length).toBeGreaterThan(0);
        for (const e of added) expect(e.session).toBe(r.session);
      },
    ));
});
