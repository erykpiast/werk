// The named behaviours of the agent runner, against the fake agent. See #pipe-agent-runner.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { foldBoard } from "../board/fold";
import { loadBoardEventTypes } from "../board/load-events";
import { foldPipeline } from "../pipeline/fold";
import { JUDGE_TOOLS } from "./run-policy";
import { runAgent } from "./runner";

let dir: string;
let work: string;
let script: string;

const result = {
  type: "result",
  total_cost_usd: 0.5,
  usage: { input_tokens: 10, output_tokens: 20 },
};

beforeEach(async () => {
  await loadBoardEventTypes();
  dir = mkdtempSync(join(tmpdir(), "werk-runner-"));
  work = join(dir, "work");
  mkdirSync(work);
  script = join(dir, "script.json");
  const roles = Object.fromEntries(
    ["builder", "grader", "binder"].map((role) => [
      role,
      { replies: [[{ event: { type: "assistant", text: "hi" } }, { event: result }]] },
    ]),
  );
  writeFileSync(script, JSON.stringify({ roles }));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const real = { WERK_LOG: "/real/log.jsonl", WERK_BOARD: "/real/board.jsonl" };
const base = () => ({ PATH: process.env.PATH, WERK_AGENT_SCRIPT: script, ...real });

const launches = () =>
  readFileSync(`${script}.launches.jsonl`, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .filter((r) => r.type === "launch");

const start = (role: "builder" | "grader" | "binder", extra = {}) =>
  runAgent({
    role,
    cwd: work,
    prompt: "go",
    run: "r1",
    mapDir: join(dir, "map"),
    baseEnv: base(),
    ...extra,
  });

describe("runAgent", () => {
  test("the launch record shows the role and the session tag of a builder and a grader", async () => {
    const b = await start("builder");
    const g = await start("grader");
    const [bl, gl] = launches();
    expect(bl.env.WERK_AGENT_ROLE).toBe("builder");
    expect(bl.env.WERK_SESSION).toBe(b.session);
    expect(gl.env.WERK_AGENT_ROLE).toBe("grader");
    expect(gl.env.WERK_SESSION).toBe(g.session);
  });

  test("a builder carries the project settings and a scratch map that is gone after the build", async () => {
    await start("builder");
    const [launch] = launches();
    expect(launch.env.WERK_LOG).toBe(real.WERK_LOG);
    expect(launch.env.WERK_BOARD).toBe(real.WERK_BOARD);
    expect(launch.env.WERK_SCRATCH_MAP).toMatch(/werk-scratch-.*\.werk$/);
    expect(existsSync(launch.env.WERK_SCRATCH_MAP)).toBe(false);
  });

  test("a binder carries no project setting, though the starting process holds them", async () => {
    await start("binder");
    const [launch] = launches();
    expect(launch.env.WERK_LOG).toBeUndefined();
    expect(launch.env.WERK_BOARD).toBeUndefined();
    expect(launch.env.WERK_SCRATCH_MAP).toBeUndefined();
  });

  test("a grader carries the fixed read-only tool list and no agent instructions", async () => {
    await start("grader");
    const { args } = launches()[0];
    expect(args[args.indexOf("--allowedTools") + 1]).toBe(JUDGE_TOOLS.join(","));
    expect(args).not.toContain("--append-system-prompt");
    expect(args).not.toContain("--agents");
  });

  test("a builder carries the agent instructions", async () => {
    await start("builder");
    expect(launches()[0].args).toContain("--append-system-prompt");
  });

  test("a builder start and end go to the board log, and the session is not running after", async () => {
    const { session, logPath } = await start("builder");
    const board = readFileSync(join(dir, "map", "board.jsonl"), "utf8");
    const folded = foldBoard(board);
    expect(folded.setAside).toEqual([]);
    expect(folded.board.sessions?.[session]?.ended).toBe(true);
    const events = board
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(events.map((e) => e.type)).toEqual(["session_started", "session_ended"]);
    expect(events[0].pid).toBeGreaterThan(0);
    expect(events[0].log).toBe(`sessions/${session}.jsonl`);
    expect(existsSync(logPath)).toBe(true);
  });

  test("a grader writes no board event", async () => {
    await start("grader");
    expect(existsSync(join(dir, "map", "board.jsonl"))).toBe(false);
  });

  test("the session log holds one timed line per stream event", async () => {
    const { logPath } = await start("builder");
    const lines = readFileSync(logPath, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(lines.map((l) => JSON.parse(l.line).type)).toEqual(["assistant", "result"]);
    for (const l of lines) expect(Number.isNaN(Date.parse(l.at))).toBe(false);
  });

  test("the pipeline log holds a started and an ended step with the session's cost", async () => {
    const { session } = await start("grader");
    const { steps, setAside } = foldPipeline(
      readFileSync(join(dir, "map", "pipeline.jsonl"), "utf8"),
    );
    expect(setAside).toEqual([]);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ stepId: session, step: "grader", run: "r1", result: "ok" });
    expect(steps[0]?.cost).toEqual({
      usd: 0.5,
      tokens: { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 },
    });
  });

  test("a failed exit is recorded as a failed step and the board end is still written", async () => {
    writeFileSync(
      script,
      JSON.stringify({
        roles: { builder: { replies: [[{ event: { type: "assistant" } }]], exit: 3 } },
      }),
    );
    const { session, exit } = await start("builder");
    expect(exit.code).toBe(3);
    const steps = foldPipeline(readFileSync(join(dir, "map", "pipeline.jsonl"), "utf8")).steps;
    expect(steps[0]?.result).toBe("failed");
    expect(
      foldBoard(readFileSync(join(dir, "map", "board.jsonl"), "utf8")).board.sessions?.[session]
        ?.ended,
    ).toBe(true);
  });

  test("an ask that nobody answers is denied and logged", async () => {
    writeFileSync(
      script,
      JSON.stringify({
        roles: {
          builder: { replies: [[{ ask: { id: "a1", tool: "Bash", input: { command: "x" } } }]] },
        },
      }),
    );
    const { logPath } = await start("builder");
    const answers = readFileSync(logPath, "utf8")
      .split("\n")
      .filter((l) => l.includes("werk_answer"));
    expect(answers).toHaveLength(1);
    expect(answers[0]).toContain("deny");
    const record = readFileSync(`${script}.launches.jsonl`, "utf8");
    expect(record).toContain('"behavior":"deny"');
  });

  test("an ask that the callback allows is allowed", async () => {
    writeFileSync(
      script,
      JSON.stringify({
        roles: {
          builder: { replies: [[{ ask: { id: "a1", tool: "Bash", input: { command: "x" } } }]] },
        },
      }),
    );
    await start("builder", { onAsk: async () => ({ allow: true }) });
    expect(readFileSync(`${script}.launches.jsonl`, "utf8")).toContain('"behavior":"allow"');
  });
});
