import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadBoardEventTypes } from "../server/board/load-events";
import { runAgent } from "../server/agent/runner";

setDefaultTimeout(60000);
const base = process.env.WERK_BASE as string;
const fakeBin = join(import.meta.dirname, "..", "test", "fake-bin");

type Ctx = { dir: string; map: string; script: string };
async function withProject(roles: Record<string, unknown>, f: (c: Ctx) => Promise<void>) {
  await loadBoardEventTypes();
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-ov2-"));
  const script = join(dir, "script.json");
  try {
    cpSync(base, dir, { recursive: true });
    writeFileSync(script, JSON.stringify({ roles }));
    await f({ dir, map: join(dir, ".werk"), script });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const start = (c: Ctx, role: string, env: Record<string, string> = {}, extra: Record<string, unknown> = {}) =>
  runAgent({
    role,
    cwd: c.dir,
    prompt: "go",
    run: "r1",
    mapDir: c.map,
    baseEnv: { PATH: `${fakeBin}:${process.env.PATH}`, WERK_AGENT_SCRIPT: c.script, ...env },
    ...extra,
  } as never);
const records = (c: Ctx) =>
  existsSync(`${c.script}.launches.jsonl`)
    ? readFileSync(`${c.script}.launches.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : [];
const sessionLines = (path: string) =>
  readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l).line as string);
const acts = (path: string) =>
  sessionLines(path).map((l) => JSON.parse(l)).filter((e) => e.type === "werk_overseer");
const use = (id: string, input: unknown = {}) => ({
  event: { type: "assistant", message: { content: [{ type: "tool_use", id, name: "Bash", input }] } },
});
const done = (id: string) => ({
  event: { type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] } },
});
const verdict = (v: unknown) => ({ event: { type: "result", result: JSON.stringify(v) } });
const notLooping = verdict({ verdict: "not_looping", reason: "progress" });

describe("10.1", () => {
  test("frozen call is cancelled and the agent gets the evidence", async () =>
    withProject(
      { builder: { replies: [[use("t1"), { run: { command: "sleep 30" } }]], hang: true } },
      async (c) => {
        const run = await start(c, "builder", { WERK_SILENCE_MS: "400", WERK_CAP_MS: "4000" });
        const a = acts(run.logPath);
        const cancel = a.filter((x) => x.act === "cancel_call");
        expect(cancel).toHaveLength(1);
        expect(cancel[0].evidence).toMatch(/no CPU/);
        expect(cancel[0].evidence).toMatch(/no output/);
        // The sleep was killed, so the shell command ended long before 30 seconds.
        const ran = records(c).filter((r) => r.type === "run");
        expect(ran).toHaveLength(1);
        expect(ran[0].code).not.toBe(0);
        const msgs = records(c).filter((r) => r.type === "message").map((r) => r.text as string);
        expect(msgs.some((t) => /no CPU/.test(t) && /no output/.test(t))).toBe(true);
      },
    ));
});

describe("10.2", () => {
  test("busy call and failed probe are not cancelled; samples logged", async () => {
    const busy = "end=$((SECONDS+3)); while [ $SECONDS -lt $end ]; do :; done";
    await withProject(
      { builder: { replies: [[use("t1"), { run: { command: busy } }]] } },
      async (c) => {
        const run = await start(c, "builder", { WERK_SILENCE_MS: "400" });
        const a = acts(run.logPath);
        expect(a.filter((x) => x.act === "cancel_call" || x.act === "cancel")).toEqual([]);
        const ran = records(c).filter((r) => r.type === "run");
        expect(ran[0].code).toBe(0);
        const s = a.filter((x) => x.act === "samples");
        expect(s).toHaveLength(1);
        expect(s[0].samples).toBeGreaterThan(0);
        expect(s[0].failed).toBe(0);
      },
    );
    await withProject(
      { builder: { replies: [[use("t1"), { run: { command: "sleep 2" } }]] } },
      async (c) => {
        const run = await start(c, "builder", { WERK_SILENCE_MS: "400" }, { probe: async () => ({ ok: false }) });
        const a = acts(run.logPath);
        expect(a.filter((x) => x.act === "cancel_call" || x.act === "cancel")).toEqual([]);
        expect(records(c).filter((r) => r.type === "run")[0].code).toBe(0);
        const s = a.filter((x) => x.act === "samples");
        expect(s).toHaveLength(1);
        expect(s[0].samples).toBeGreaterThan(0);
        expect(s[0].failed).toBe(s[0].samples);
      },
    );
  });
});

const loopCalls = [use("t1", { c: "grep x" }), done("t1"), use("t2", { c: "grep x" }), done("t2")];

describe("10.3", () => {
  test("looping verdict cancels with the reason; no new calls, no new ask", async () => {
    await withProject(
      {
        builder: { replies: [loopCalls], hang: true },
        classifier: { replies: [[verdict({ verdict: "looping", reason: "same grep again" })]] },
      },
      async (c) => {
        const run = await start(c, "builder", { WERK_LOOP_MS: "300", WERK_CAP_MS: "20000" }, { prompt: "BRIEFTEXT" });
        expect(run.cancelled).toBe("loop");
        expect(run.loopReason).toBe("same grep again");
        const cancel = acts(run.logPath).filter((x) => x.act === "cancel");
        expect(cancel).toHaveLength(1);
        expect(cancel[0].reason).toBe("loop");
        expect(JSON.stringify(cancel[0])).toContain("same grep again");
        const asked = records(c).filter((r) => r.type === "message" && r.role === "classifier");
        expect(asked).toHaveLength(1);
        expect(asked[0].text).toContain("BRIEFTEXT");
        expect(asked[0].text).toContain("grep x");
      },
    );
  });
  test("a later interval with no new tool call does not ask again", async () =>
    withProject(
      {
        builder: { replies: [loopCalls], hang: true },
        classifier: { replies: [[notLooping], [notLooping], [notLooping]] },
      },
      async (c) => {
        const p = start(c, "builder", { WERK_LOOP_MS: "300", WERK_CAP_MS: "20000" }, {
          onStart: (agent: { stop: () => void }) => {
            setTimeout(() => agent.stop(), 2500);
          },
        });
        const run = await p;
        expect(run.cancelled).toBeUndefined();
        const launches = records(c).filter((r) => r.type === "launch" && r.role === "classifier");
        expect(launches).toHaveLength(1);
      },
    ));
});

describe("10.4", () => {
  // The cap is scaled from 60 seconds to 1.5 seconds; the stretches keep their ratio.
  test("healthy session gets three extensions and ends at four caps", async () =>
    withProject(
      {
        builder: { replies: [loopCalls], hang: true },
        classifier: { replies: [[notLooping], [notLooping], [notLooping], [notLooping]] },
      },
      async (c) => {
        const cap = 1500;
        const t0 = Date.now();
        const run = await start(c, "builder", { WERK_LOOP_MS: "300", WERK_CAP_MS: String(cap), WERK_SILENCE_MS: "60000" });
        const took = Date.now() - t0;
        expect(run.cancelled).toBe("cap");
        const a = acts(run.logPath);
        expect(a.filter((x) => x.act === "extend").map((x) => x.stretch)).toEqual([2, 3, 4]);
        const cancel = a.filter((x) => x.act === "cancel");
        expect(cancel).toHaveLength(1);
        expect(cancel[0].reason).toBe("cap");
        expect(cancel[0].stretches).toBe(4);
        expect(took).toBeGreaterThanOrEqual(cap * 4 - 200);
        expect(took).toBeLessThan(cap * 4 + 4000);
      },
    ));
});

describe("10.5", () => {
  const cap = "1500";
  test("no verdict ends at the cap", async () =>
    withProject(
      {
        builder: { replies: [loopCalls], hang: true },
        classifier: { replies: [[{ event: { type: "assistant" } }]] },
      },
      async (c) => {
        const t0 = Date.now();
        const run = await start(c, "builder", { WERK_LOOP_MS: "300", WERK_CAP_MS: cap });
        expect(run.cancelled).toBe("cap");
        expect(Date.now() - t0).toBeLessThan(3500);
        expect(acts(run.logPath).filter((x) => x.act === "extend")).toEqual([]);
      },
    ));
  test("looping verdict ends at the cap, not extended", async () =>
    withProject(
      {
        builder: { replies: [loopCalls], hang: true },
        classifier: { replies: [[verdict({ verdict: "looping", reason: "same grep again" })]] },
      },
      async (c) => {
        const run = await start(c, "builder", { WERK_LOOP_MS: "300", WERK_CAP_MS: cap });
        const cancel = acts(run.logPath).filter((x) => x.act === "cancel");
        expect(cancel).toHaveLength(1);
        expect(cancel[0].reason).toBe("cap");
        expect(acts(run.logPath).filter((x) => x.act === "extend")).toEqual([]);
      },
    ));
});
