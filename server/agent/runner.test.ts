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
    ["builder", "grader", "binder", "spec-writer", "ticket-writer"].map((role) => [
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

const start = (
  role: "builder" | "grader" | "binder" | "spec-writer" | "ticket-writer",
  extra = {},
) =>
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

describe("the plan writers in the runner", () => {
  const writers = ["spec-writer", "ticket-writer"] as const;
  const file = () => join(work, "out.md");
  const write = (roles: object) => writeFileSync(script, JSON.stringify({ roles }));
  const acts = (path: string) =>
    readFileSync(path, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(JSON.parse(l).line))
      .filter((e) => e.type === "werk_overseer");

  test("a launch of each writer records its role and no project setting", async () => {
    for (const role of writers) await start(role, { writes: [file()] });
    const records = launches();
    expect(records.map((l) => l.env.WERK_AGENT_ROLE)).toEqual([...writers]);
    for (const launch of records) {
      expect(launch.env.WERK_LOG).toBeUndefined();
      expect(launch.env.WERK_BOARD).toBeUndefined();
      expect(launch.env.WERK_SCRATCH_MAP).toBeUndefined();
      expect(launch.args).not.toContain("--append-system-prompt");
      expect(launch.args).not.toContain("--agents");
    }
  });

  test("the launch arguments allow reads and read-only git, and writes to the named file only", async () => {
    await start("spec-writer", { writes: [file()] });
    const { args } = launches()[0];
    const allowed: string[] = args[args.indexOf("--allowedTools") + 1].split(",");
    expect(allowed).toContain("Read");
    expect(allowed).toContain("Grep");
    expect(allowed).toContain("Bash(git log:*)");
    expect(allowed).toContain(`Write(/${file()})`);
    expect(allowed.filter((rule) => rule.startsWith("Write"))).toHaveLength(1);
    expect(args[args.indexOf("--permission-mode") + 1]).toBe("dontAsk");
  });

  test("a permission ask is refused at once, with no classification and no wait", async () => {
    write({
      "ticket-writer": {
        replies: [[{ ask: { id: "a1", tool: "Bash", input: { command: "curl x" } } }]],
      },
    });
    const run = await start("ticket-writer", {
      classify: async () => {
        throw new Error("a writer's ask is not classified");
      },
    });
    const answered = readFileSync(`${script}.launches.jsonl`, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((r) => r.type === "answer");
    expect(answered).toHaveLength(1);
    expect(answered[0].behavior).toBe("deny");
    expect(acts(run.logPath).map((a) => a.act)).toEqual(["ask", "deny"]);
  });

  test("a writer that is silent past the caller's cap is ended for silence", async () => {
    write({ "spec-writer": { replies: [[{ event: { type: "assistant" } }]], hang: true } });
    const run = await start("spec-writer", { silenceMs: 300 });
    expect(run.cancelled).toBe("silence");
    expect(acts(run.logPath)[0]).toMatchObject({ act: "cancel", reason: "silence" });
  });

  test("a writer that runs past the caller's wall-clock cap is ended for the cap", async () => {
    write({
      "ticket-writer": {
        replies: [
          [{ event: { type: "assistant" } }, { sleep: 600 }, { event: { type: "assistant" } }],
        ],
        hang: true,
      },
    });
    const run = await start("ticket-writer", {
      silenceMs: 60_000,
      capMs: 200,
      classify: async () => undefined,
    });
    expect(run.cancelled).toBe("cap");
  });

  test("each writer session has a start and an end with time and cost under the given run id", async () => {
    const spec = await start("spec-writer", { run: "plan-1" });
    const tickets = await start("ticket-writer", { run: "plan-1" });
    const { steps, setAside } = foldPipeline(
      readFileSync(join(dir, "map", "pipeline.jsonl"), "utf8"),
    );
    expect(setAside).toEqual([]);
    expect(steps.map((s) => [s.stepId, s.step, s.run, s.result])).toEqual([
      [spec.session, "spec-writer", "plan-1", "ok"],
      [tickets.session, "ticket-writer", "plan-1", "ok"],
    ]);
    for (const step of steps) {
      expect(step.cost?.usd).toBe(0.5);
      expect(step.wallMs).toBeGreaterThanOrEqual(0);
    }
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
    // The call's process keeps using CPU, so the in-flight check finds it working.
    let cpu = 0;
    const run = await start("grader", {
      baseEnv: { ...base(), WERK_SILENCE_MS: "300" },
      probe: async () => {
        cpu += 10;
        return { ok: true, procs: [{ pid: 1, ppid: 0, cpuMs: cpu }] };
      },
    });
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

describe("the overseer in-flight, loop and cap checks", () => {
  const call = (id: string) => ({
    event: {
      type: "assistant",
      message: { content: [{ type: "tool_use", id, name: "Bash", input: { command: "x" } }] },
    },
  });
  const done = (id: string) => ({
    event: {
      type: "user",
      message: { content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] },
    },
  });
  const write = (roles: object) => writeFileSync(script, JSON.stringify({ roles }));
  const records = () =>
    existsSync(`${script}.launches.jsonl`)
      ? readFileSync(`${script}.launches.jsonl`, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l))
      : [];
  const acts = (path: string) =>
    readFileSync(path, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(JSON.parse(l).line))
      .filter((e) => e.type === "werk_overseer");
  const env = (extra: Record<string, string>) => ({ ...base(), WERK_SILENCE_MS: "300", ...extra });
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const hung = { grader: { replies: [[call("t1")]], hang: true } };

  /** Runs a hung session; `watch` sees the live agent and ends it when it has seen enough. */
  const hungRun = (
    extra: Record<string, unknown>,
    watch: (stop: () => void) => Promise<void>,
    role: "grader" | "builder" = "grader",
  ) => {
    let agent: { stop: () => void } | undefined;
    const run = start(role, { onStart: (a: { stop: () => void }) => (agent = a), ...extra });
    void watch(() => agent?.stop());
    return run;
  };

  test("a call whose process uses no CPU and prints nothing for the silence limit is cancelled, and the agent gets the evidence", async () => {
    write(hung);
    const killed: number[] = [];
    const run = await hungRun(
      {
        baseEnv: env({}),
        probe: async () => ({ ok: true, procs: [{ pid: 4242, ppid: 1, cpuMs: 100 }] }),
        kill: (pid: number) => killed.push(pid),
      },
      async (stop) => {
        for (let i = 0; i < 100 && !records().some((r) => r.text?.includes("cancelled")); i++) {
          await sleep(50);
        }
        stop();
      },
    );
    expect(killed[0]).toBe(4242);
    expect(run.cancelled).toBeUndefined();
    expect(acts(run.logPath).map((a) => a.act)).toContain("cancel_call");
    const message = records().find((r) => r.type === "message" && r.text.includes("cancelled"));
    expect(message.text).toContain("4242");
  });

  test("a call whose process keeps using CPU is not cancelled", async () => {
    write(hung);
    let cpu = 0;
    const killed: number[] = [];
    const run = await hungRun(
      {
        baseEnv: env({}),
        probe: async () => {
          cpu += 50;
          return { ok: true, procs: [{ pid: 4242, ppid: 1, cpuMs: cpu }] };
        },
        kill: (pid: number) => killed.push(pid),
      },
      async (stop) => {
        await sleep(1000);
        stop();
      },
    );
    expect(killed).toEqual([]);
    expect(acts(run.logPath).map((a) => a.act)).not.toContain("cancel_call");
  });

  test("a failed probe cancels nothing and is counted", async () => {
    write(hung);
    const killed: number[] = [];
    const run = await hungRun(
      { baseEnv: env({}), probe: async () => ({ ok: false }), kill: (p: number) => killed.push(p) },
      async (stop) => {
        await sleep(1000);
        stop();
      },
    );
    expect(killed).toEqual([]);
    expect(run.cancelled).toBeUndefined();
    const all = acts(run.logPath);
    expect(all.filter((a) => a.act === "probe_failed").length).toBeGreaterThan(0);
    const counted = all.find((a) => a.act === "samples");
    expect(counted.failed).toBe(counted.samples);
  });

  test("a frozen call with no process of its own cancels the session", async () => {
    write(hung);
    const run = await hungRun(
      { baseEnv: env({}), probe: async () => ({ ok: true, procs: [] }) },
      async () => {},
    );
    expect(run.cancelled).toBe("frozen");
  });

  const loopVerdict = (v: unknown) => ({ event: { type: "result", result: JSON.stringify(v) } });
  const sessionScript = (verdict: object[]) => ({
    builder: { replies: [[call("t1"), done("t1")]], hang: true },
    classifier: { replies: [verdict] },
  });
  const loopEnv = (extra: Record<string, string>) =>
    env({ WERK_SILENCE_MS: "60000", WERK_LOOP_MS: "100", ...extra });

  test("a session the classifier calls looping is cancelled with the reason", async () => {
    write(sessionScript([loopVerdict({ verdict: "looping", reason: "same edit again" })]));
    const run = await hungRun({ baseEnv: loopEnv({}) }, async () => {}, "builder");
    expect(run.cancelled).toBe("loop");
    expect(run.loopReason).toBe("same edit again");
    const prompt = records().find((r) => r.type === "message" && r.role === "classifier");
    expect(prompt.text).toContain("Bash");
  });

  test("a session judged not looping runs past its cap and ends at four times the cap", async () => {
    write(sessionScript([loopVerdict({ verdict: "not_looping", reason: "moves" })]));
    const began = Date.now();
    const run = await hungRun(
      // The cap clock starts when the overseer starts, so a cap shorter than a loaded machine's
      // start-up of the fake agents would end the session before its first verdict.
      { baseEnv: loopEnv({ WERK_CAP_MS: "1000" }) },
      async () => {},
      "builder",
    );
    const elapsed = Date.now() - began;
    expect(run.cancelled).toBe("cap");
    expect(acts(run.logPath).filter((a) => a.act === "extend")).toHaveLength(3);
    expect(elapsed).toBeGreaterThanOrEqual(3900);
    expect(elapsed).toBeLessThan(10000);
  });

  test("a session with no verdict ends at the cap", async () => {
    write(sessionScript([{ event: { type: "assistant" } }]));
    const began = Date.now();
    // The cap waits for a classifier call in flight. A short ask timeout and a loop interval that
    // spawns no second call keep that wait bounded when the machine is too loaded to start the fake
    // classifier quickly.
    const run = await hungRun(
      {
        baseEnv: loopEnv({ WERK_CAP_MS: "1000", WERK_LOOP_MS: "300", WERK_ASK_TIMEOUT_MS: "500" }),
      },
      async () => {},
      "builder",
    );
    expect(run.cancelled).toBe("cap");
    expect(acts(run.logPath).filter((a) => a.act === "extend")).toEqual([]);
    // Start-up of the fake agents counts in the elapsed time, so the bound is loose; the empty
    // extend list above is what shows the cap was not extended.
    expect(Date.now() - began).toBeLessThan(10000);
  });
});
