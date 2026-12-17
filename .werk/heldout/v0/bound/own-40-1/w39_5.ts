// v0/39 step 5: the loop classification, the stretches of a healthy session and the clamp of the caps.
// Two real sessions of the product's own runner of agents (runAgent, with the overseer of a builder pass) run side by side
// against a stand-in harness, on a clock that runs SPEED times faster than the wall clock: the session cap is 600 seconds
// and a healthy session ends at 2400, which a real run could not wait for. Usage: bun w39_5.ts   (WERK_ROOT is the checkout)
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENTS_MAX, CAP_SECONDS_MAX, clampCaps, overseerFailure, SILENCE_MS } from "@werk/build";
import type { Harness, HarnessEvent, HarnessSession } from "@werk/harness-port";
import type { Runner, RunnerProcess } from "@werk/runner-port";
import { runAgent } from "../core/program/src/worker/agent.ts";
import { overseerFor, sessionCapMs } from "../core/program/src/worker/overseer.ts";

const SPEED = 400;
const realNow = Date.now.bind(Date);
const t0 = realNow();
const virtualNow = () => t0 + (realNow() - t0) * SPEED;
Date.now = virtualNow;
/** Virtual seconds since the start. */
const seconds = () => (virtualNow() - t0) / 1000;

function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

const dir = mkdtempSync(join(tmpdir(), "w39-"));

// A command that asks for a cap of 2000 seconds and 9 agents at once.
const asked = clampCaps({ capSeconds: 2000, agents: 9 });
check(asked.capSeconds === 900 && asked.agents === 5, `the clamp of 2000 seconds and 9 agents: ${JSON.stringify(asked)}`);
check(CAP_SECONDS_MAX === 900 && AGENTS_MAX === 5, "the largest cap is 900 seconds and 5 agents");
check(sessionCapMs({ WERK_SESSION_CAP_SECONDS: "2000", WERK_AGENTS: "9" }) === 900_000, "the session cap read from the settings is clamped to 900 seconds");
check(sessionCapMs({ WERK_SESSION_CAP_SECONDS: "600" }) === 600_000, "a cap of 600 seconds is kept");

/** A stand-in session that the test drives with pushed events. */
function session(name: string) {
  const queue: HarnessEvent[] = [];
  let wake: (() => void) | undefined;
  let closed = false;
  const proc: RunnerProcess = {
    alive: () => !closed,
    output: async function* () {},
    write: () => {},
    closeInput: () => {},
    stop: async () => {},
    exited: Promise.resolve(0),
    probe: async () => ({ ok: true, cpuMs: 1, processes: 1 }),
    stopChildren: async () => {},
  };
  const live: HarnessSession = {
    async *events() {
      for (;;) {
        const next = queue.shift();
        if (next) yield next;
        else if (closed) {
          yield { type: "end", ok: false, costUsd: null, exited: true, error: "was stopped" };
          return;
        } else await new Promise<void>((resolve) => (wake = resolve));
      }
    },
    send: () => {},
    answer: () => {},
    interrupt: () => {},
    stop: async () => {
      closed = true;
      wake?.();
    },
  };
  const harness: Harness = {
    name: "stand-in",
    capabilities: { resume: false, permissionAsks: true, partialMessages: true, cost: false },
    start: async (_options, runner: Runner) => {
      await runner.start({ cmd: ["agent"], cwd: dir, env: {} });
      return live;
    },
  };
  const runner: Runner = { start: async () => proc };
  const push = (event: HarnessEvent) => {
    queue.push(event);
    wake?.();
  };
  return { name, harness, runner, push, isClosed: () => closed, log: join(dir, `${name}.jsonl`) };
}

const loopPrompts: Record<string, string[]> = {};
async function start(name: string, judge: string) {
  const s = session(name);
  loopPrompts[name] = [];
  const base = overseerFor({
    harness: s.harness,
    runner: s.runner,
    cwd: dir,
    env: {},
    brief: "build the ticket",
    logBase: join(dir, name),
    settings: { WERK_SESSION_CAP_SECONDS: "600" },
  });
  check(base.capMs === 600_000 && base.silenceMs === SILENCE_MS, `the session cap is 600 seconds and the silence limit is 60 seconds: ${base.capMs}/${base.silenceMs}`);
  let ended: { at: number; why?: string; detail?: string } | undefined;
  const done = runAgent({
    harness: s.harness,
    runner: s.runner,
    cwd: dir,
    env: {},
    prompt: "go",
    tag: name,
    log: s.log,
    signal: new AbortController().signal,
    overseer: {
      ...base,
      tickMs: 5,
      classify: async (prompt) => {
        loopPrompts[name]?.push(prompt);
        return judge;
      },
    },
  }).then((r) => {
    ended = { at: seconds(), ...(r.ended ?? {}) };
    return r;
  });
  // The session makes a tool call every 20 seconds: the same call again and again, or in the healthy one a call with a new command each time.
  let n = 0;
  const worker = (async () => {
    s.push({ type: "session", sessionId: name });
    while (!s.isClosed()) {
      n++;
      const command = name === "looping" ? "make test" : `step ${n}`;
      s.push({ type: "tool_call", id: `${name}${n}`, name: "Bash", input: { command } });
      s.push({ type: "tool_result", id: `${name}${n}`, text: "ok", error: false });
      await Bun.sleep((20 * 1000) / SPEED);
    }
  })();
  return { done, ended: () => ended, worker, log: s.log };
}

const logLines = (file: string) =>
  readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>);

let failure: unknown;
try {
  const healthy = await start("healthy", "NOT LOOPING: the calls move toward the ticket");
  const looping = await start("looping", "LOOPING: it runs make test again and again with no edit between");

  // The looping session is judged at 5 minutes and cancelled at once.
  const second = await looping.done;
  const loopedAt = seconds();
  check(second.ok === false && second.ended?.why === "looping", `the looping session is cancelled: ${JSON.stringify(second.ended)}`);
  check(second.ended?.detail.includes("again and again with no edit"), `the cancel carries the reason of the classifier: ${second.ended?.detail}`);
  const at = looping.ended()?.at ?? 0;
  check(at >= 290 && at < 330, `the looping session ends at once after the judgement at 5 minutes: ${at}s`);
  check(loopedAt < 600, `it ended before the cap: ${loopedAt}s`);
  const verdicts = logLines(looping.log).filter((e) => e.act === "loop-verdict");
  check(verdicts.length >= 1 && verdicts[0]?.looping === true, `the log shows the verdict: ${JSON.stringify(verdicts)}`);
  check(logLines(looping.log).some((e) => e.act === "cancel-session" && e.why === "looping"), "the log shows the cancel with looping as the reason");
  check((loopPrompts.looping?.[0] ?? "").includes("make test"), "the classifier read the tool calls");
  // The next pass is told why.
  const brief = overseerFailure("looping", second.ended?.detail ?? "");
  check(brief.includes("again and again with no edit") && /looped/.test(brief), `the failure that the next pass reads holds the reason: ${brief}`);

  // The healthy session is judged not looping, and gets a stretch at 600, 1200 and 1800 seconds. At 2400 it ends.
  check(!healthy.ended(), `the healthy session still runs when the other one ended at ${loopedAt}s`);
  const first = await healthy.done;
  const endedAt = (healthy.ended()?.at ?? 0) * 1000;
  check(first.ok === false && first.ended?.why === "cap", `the healthy session ends with the cap as the reason: ${JSON.stringify(first.ended)}`);
  check(endedAt / 1000 >= 2400 && endedAt / 1000 < 2440, `the healthy session ends at 2400 seconds, after three more stretches: ${endedAt / 1000}s`);
  check(/2400 seconds/.test(first.ended?.detail ?? ""), `the reason names the cap: ${first.ended?.detail}`);
  const hlog = logLines(healthy.log);
  const notLooping = hlog.filter((e) => e.act === "loop-verdict" && e.looping === false);
  check(notLooping.length >= 7, `the healthy session was judged each 5 minutes and never looping: ${notLooping.length}`);
  check(hlog.some((e) => e.act === "cancel-session" && e.why === "cap"), "the log shows the cancel with the cap as the reason");
  check(hlog.filter((e) => e.act === "cancel-session").length === 1, "the session is cancelled once");
  check(!hlog.some((e) => e.act === "cancel-session" && (e.why === "silent" || e.why === "frozen")), "never silent: its events came all the time");
  await Promise.all([healthy.worker, looping.worker]);
  console.log("ok 39.5");
} catch (e) {
  failure = e;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
if (failure) {
  console.log(String((failure as Error).message ?? failure));
  process.exit(1);
}
process.exit(0);
