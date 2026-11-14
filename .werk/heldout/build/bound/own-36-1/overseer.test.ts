import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadBoardEventTypes } from "../server/board/load-events";
import { runAgent } from "../server/agent/runner";

setDefaultTimeout(60000);
const base = process.env.WERK_BASE as string;
const fakeBin = join(import.meta.dirname, "..", "test", "fake-bin");
const result = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };

type Ctx = { dir: string; map: string; script: string };
async function withProject(roles: Record<string, unknown>, f: (c: Ctx) => Promise<void>) {
  await loadBoardEventTypes();
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-ov-"));
  const script = join(dir, "script.json");
  try {
    cpSync(base, dir, { recursive: true });
    writeFileSync(script, JSON.stringify({ roles }));
    await f({ dir, map: join(dir, ".werk"), script });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const start = (c: Ctx, role: string, env: Record<string, string> = {}, extra = {}) =>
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
  readFileSync(`${c.script}.launches.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const sessionLines = (path: string) =>
  readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l).line as string);
const acts = (path: string) =>
  sessionLines(path).map((l) => JSON.parse(l)).filter((e) => e.type === "werk_overseer");
const ask = { ask: { id: "a1", tool: "Bash", input: { command: "curl example" } } };
const verdict = (v: unknown) => ({ event: { type: "result", result: JSON.stringify(v) } });

describe("09.1", () => {
  test("allowed ask runs; log has ask and allow with comment", async () =>
    withProject(
      {
        builder: { replies: [[ask]] },
        classifier: { replies: [[verdict({ verdict: "allow", comment: "fits the ticket" })]] },
      },
      async (c) => {
        const { logPath } = await start(c, "builder");
        const answers = records(c).filter((r) => r.type === "answer");
        expect(answers.map((a) => a.behavior)).toEqual(["allow"]);
        const a = acts(logPath);
        expect(a[0]).toMatchObject({ act: "ask", tool: "Bash", input: { command: "curl example" } });
        expect(a[1]).toMatchObject({ act: "allow", comment: "fits the ticket" });
      },
    ));
});

describe("09.2", () => {
  const cases: [string, unknown, Record<string, string>][] = [
    ["no verdict", { replies: [[{ event: { type: "assistant" } }]] }, {}],
    ["unreadable", { replies: [[{ event: { type: "result", result: "sure, go ahead" } }]] }, {}],
    ["timeout", { replies: [[{ event: { type: "assistant" } }]], hang: true }, { WERK_ASK_TIMEOUT_MS: "300" }],
  ];
  for (const [name, classifier, env] of cases) {
    test(`ask with ${name} is denied`, async () =>
      withProject({ builder: { replies: [[ask]] }, classifier }, async (c) => {
        const t0 = Date.now();
        const { logPath } = await start(c, "builder", env);
        const answers = records(c).filter((r) => r.type === "answer");
        expect(answers).toHaveLength(1);
        expect(answers[0].behavior).toBe("deny");
        expect(answers[0].message).toBeTruthy();
        expect(acts(logPath).map((a) => a.act)).toEqual(["ask", "deny"]);
        // The run ended by itself, with no person answering.
        expect(Date.now() - t0).toBeLessThan(30000);
      }));
  }
});

describe("09.3", () => {
  test("silent session is cancelled with reason silence", async () =>
    withProject({ builder: { replies: [[{ event: { type: "assistant" } }]], hang: true } }, async (c) => {
      const run = await start(c, "builder", { WERK_SILENCE_MS: "300" });
      expect(run.cancelled).toBe("silence");
      const cancel = acts(run.logPath).filter((a) => a.act === "cancel");
      expect(cancel).toHaveLength(1);
      expect(cancel[0].reason).toBe("silence");
    }));
});

describe("09.4", () => {
  test("streamed text and a long tool call are not silence; text not logged", async () => {
    const token = { event: { type: "stream_event", event: { type: "content_block_delta", delta: { text: "SECRETPIECE" } } } };
    const use = { event: { type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: {} }] } } };
    const done = { event: { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] } } };
    const pieces = [token, { sleep: 150 }, token, { sleep: 150 }, token, { sleep: 150 }, token, { sleep: 150 }, token, { sleep: 150 }, token];
    await withProject(
      { builder: { replies: [[{ event: { type: "assistant" } }, ...pieces, use, { sleep: 1000 }, done, { event: result }]] } },
      async (c) => {
        const run = await start(c, "builder", { WERK_SILENCE_MS: "400" });
        expect(run.cancelled).toBeUndefined();
        expect(acts(run.logPath).filter((a) => a.act === "cancel")).toEqual([]);
        const text = sessionLines(run.logPath).join("\n");
        expect(text).not.toContain("stream_event");
        expect(text).not.toContain("SECRETPIECE");
        expect(text).toContain('"type":"result"');
      },
    );
  });
});

describe("09.5", () => {
  test("binder keeps the longer limit while builder is cancelled", async () =>
    withProject(
      {
        builder: { replies: [[{ event: { type: "assistant" } }]], hang: true },
        binder: { replies: [[{ event: { type: "assistant" } }, { sleep: 1500 }, { event: result }]] },
      },
      async (c) => {
        const env = { WERK_SILENCE_MS: "300" };
        const [b, n] = await Promise.all([start(c, "builder", env), start(c, "binder", env)]);
        expect(b.cancelled).toBe("silence");
        expect(n.cancelled).toBeUndefined();
        expect(acts(n.logPath).filter((a) => a.act === "cancel")).toEqual([]);
        expect(sessionLines(n.logPath).join("\n")).toContain('"type":"result"');
      },
    ));
});
