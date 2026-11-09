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

  test("a run that ends with a result and has to be killed is recorded as ok", async () => {
    writeFileSync(
      script,
      JSON.stringify({ roles: { grader: { replies: [[{ event: result }]], hang: true } } }),
    );
    await start("grader");
    const steps = foldPipeline(readFileSync(join(dir, "map", "pipeline.jsonl"), "utf8")).steps;
    expect(steps[0]?.result).toBe("ok");
  });
});

describe("the overseer in the runner", () => {
  const ask = (id: string, tool = "Bash") => ({ ask: { id, tool, input: { command: "curl x" } } });
  const verdict = (v: unknown) => ({ event: { type: "result", result: JSON.stringify(v) } });
  const sessionLines = (path: string) =>
    readFileSync(path, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l).line as string);
  const acts = (path: string) =>
    sessionLines(path)
      .map((l) => JSON.parse(l))
      .filter((e) => e.type === "werk_overseer");
  const write = (roles: object) => writeFileSync(script, JSON.stringify({ roles }));
  const answers = () =>
    readFileSync(`${script}.launches.jsonl`, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((r) => r.type === "answer");

  test("a builder ask that the classifier allows runs, and the log holds the ask and the allow", async () => {
    write({
      builder: { replies: [[ask("a1")]] },
      classifier: { replies: [[verdict({ verdict: "allow", comment: "fits the ticket" })]] },
    });
    const { logPath } = await start("builder", { ticket: "fetch x" });
    expect(answers().map((a) => a.behavior)).toEqual(["allow"]);
    expect(acts(logPath).map((a) => a.act)).toEqual(["ask", "allow"]);
    expect(acts(logPath)[1].comment).toBe("fits the ticket");
    const prompt = readFileSync(`${script}.launches.jsonl`, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .find((r) => r.type === "message" && r.role === "classifier");
    expect(prompt.text).toContain("curl x");
    expect(prompt.text).toContain("fetch x");
  });

  test("a deny answers the agent with the classifier's comment", async () => {
    write({
      builder: { replies: [[ask("a1")]] },
      classifier: { replies: [[verdict({ verdict: "deny", comment: "not in scope" })]] },
    });
    const { logPath } = await start("builder");
    expect(answers()[0]).toMatchObject({ behavior: "deny", message: "not in scope" });
    expect(acts(logPath).map((a) => a.act)).toEqual(["ask", "deny"]);
  });

  test("a classifier that gives no verdict, or an unreadable one, means deny", async () => {
    write({
      builder: { replies: [[ask("a1")], [ask("a2")]] },
      classifier: {
        replies: [
          [{ event: { type: "assistant" } }],
          [{ event: { type: "result", result: "sure, go ahead" } }],
        ],
      },
    });
    const first = await start("builder");
    expect(answers()[0].behavior).toBe("deny");
    expect(acts(first.logPath)[1]).toMatchObject({ act: "deny" });
    await start("builder");
    expect(answers().at(-1)).toMatchObject({ id: "a2", behavior: "deny" });
  });

  test("a classifier that does not answer in time means deny", async () => {
    write({
      builder: { replies: [[ask("a1")]] },
      classifier: { replies: [[{ event: { type: "assistant" } }]], hang: true },
    });
    const { logPath } = await start("builder", {
      baseEnv: { ...base(), WERK_ASK_TIMEOUT_MS: "300" },
    });
    expect(answers()[0].behavior).toBe("deny");
    expect(acts(logPath)[1]).toMatchObject({ act: "deny", timedOut: true });
  });

  test("a session that writes no event for longer than the silence limit is cancelled", async () => {
    write({ grader: { replies: [[{ event: { type: "assistant" } }]], hang: true } });
    const run = await start("grader", { baseEnv: { ...base(), WERK_SILENCE_MS: "300" } });
    expect(run.cancelled).toBe("silence");
    expect(acts(run.logPath)[0]).toMatchObject({ act: "cancel", reason: "silence" });
    const steps = foldPipeline(readFileSync(join(dir, "map", "pipeline.jsonl"), "utf8")).steps;
    expect(steps.find((s) => s.stepId === run.session)?.result).toBe("failed");
  });

  test("streamed text keeps the clock armed and is not in the session log", async () => {
    const token = { event: { type: "stream_event", event: { type: "content_block_delta" } } };
    write({
      builder: {
        replies: [
          [
            token,
            { sleep: 150 },
            token,
            { sleep: 150 },
            token,
            { sleep: 150 },
            token,
            { event: result },
          ],
        ],
      },
    });
    const run = await start("builder", { baseEnv: { ...base(), WERK_SILENCE_MS: "300" } });
    expect(run.cancelled).toBeUndefined();
    expect(sessionLines(run.logPath).filter((l) => l.includes("stream_event"))).toEqual([]);
  });

  test("a running tool call is not silence", async () => {
    const use = {
      event: {
        type: "assistant",
        message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: {} }] },
      },
    };
    const done = {
      event: {
        type: "user",
        message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] },
      },
    };
    write({ grader: { replies: [[use, { sleep: 700 }, done, { event: result }]] } });
    const run = await start("grader", { baseEnv: { ...base(), WERK_SILENCE_MS: "300" } });
    expect(run.cancelled).toBeUndefined();
  });

  test("a binder gets the longer silence limit", async () => {
    write({
      binder: { replies: [[{ event: { type: "assistant" } }, { sleep: 700 }, { event: result }]] },
    });
    const env = { ...base(), WERK_SILENCE_MS: "300", WERK_SILENCE_BINDER_MS: "5000" };
    const run = await start("binder", { baseEnv: env });
    expect(run.cancelled).toBeUndefined();
  });
});
