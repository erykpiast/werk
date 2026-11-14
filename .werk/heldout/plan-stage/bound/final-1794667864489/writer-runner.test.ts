// Held-out tests of plan-stage/07: a spec writer and a ticket writer run through the runner.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const { runAgent } = await import(resolve(root, "server/agent/runner"));
const { foldPipeline } = await import(resolve(root, "server/pipeline/fold"));
const { loadBoardEventTypes } = await import(resolve(root, "server/board/load-events"));

type Role = "spec-writer" | "ticket-writer";
const result = { type: "result", total_cost_usd: 0.25, usage: { input_tokens: 10, output_tokens: 20 } };
const tmp: string[] = [];

beforeAll(async () => {
  await loadBoardEventTypes();
});
afterAll(() => {
  for (const d of tmp) rmSync(d, { recursive: true, force: true });
});

/** A copy of the base project, a scripted agent and a runner call with the given run id. */
function project(roles: object) {
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-07-"));
  tmp.push(dir);
  const proj = join(dir, "proj");
  cpSync(process.env.WERK_BASE as string, proj, { recursive: true });
  const script = join(dir, "script.json");
  writeFileSync(script, JSON.stringify({ roles }));
  const mapDir = join(proj, ".werk");
  const launches = () =>
    existsSync(`${script}.launches.jsonl`)
      ? readFileSync(`${script}.launches.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
      : [];
  const start = (role: Role, run: string, extra: object = {}) =>
    runAgent({
      role,
      cwd: proj,
      prompt: "write the file",
      run,
      mapDir,
      baseEnv: { PATH: `${join(root, "test/fake-bin")}:${process.env.PATH}`, WERK_AGENT_SCRIPT: script },
      ...extra,
    });
  return { proj, mapDir, launches, start };
}
const ok = { replies: [[{ event: { type: "assistant", text: "hi" } }, { event: result }]] };
const acts = (logPath: string) =>
  readFileSync(logPath, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(JSON.parse(l).line))
    .filter((e: any) => e.type === "werk_overseer");

describe("plan writers in the runner", () => {
  test("07.1 spec writer: reads, searches, read-only git and the named write are allowed", async () => {
    const p = project({ "spec-writer": ok });
    const file = join(p.proj, "docs", "spec.md");
    const run = await p.start("spec-writer", "run-1", { writes: [file] });
    expect(run.exit.code).toBe(0);
    const [launch] = p.launches().filter((l: any) => l.type === "launch");
    expect(launch.env.WERK_AGENT_ROLE).toBe("spec-writer");
    const { args } = launch;
    const allowed: string[] = args[args.indexOf("--allowedTools") + 1].split(",");
    for (const rule of ["Read", "Grep", "Glob", "Bash(git log:*)", "Bash(git diff:*)", "Bash(git status:*)"])
      expect(allowed).toContain(rule);
    expect(allowed.some((r) => r.startsWith("Write(") && r.includes(file))).toBe(true);
    expect(allowed.filter((r) => r.startsWith("Write("))).toHaveLength(1);
    // no write-capable git rule
    expect(allowed.some((r) => /git (commit|push|add|reset|checkout|rm|clean)/.test(r))).toBe(false);
    // no project settings, no agent instructions
    expect(launch.env.WERK_LOG).toBeUndefined();
    expect(launch.env.WERK_BOARD).toBeUndefined();
    expect(args).not.toContain("--append-system-prompt");
    expect(args).not.toContain("--agents");
    expect(args).not.toContain("--settings");
    expect(args).not.toContain("--setting-sources");
  });

  test("07.2 ticket writer: calls outside its task are refused at once, without a wait", async () => {
    const ask = (id: string, tool: string, input: object) => ({ ask: { id, tool, input } });
    const p = project({
      "ticket-writer": {
        replies: [
          [
            ask("w1", "Write", { file_path: join(p0(), "other.md"), content: "x" }),
            ask("g1", "Bash", { command: "git commit -am x" }),
            ask("q1", "Bash", { command: "curl example.com" }),
            { event: { type: "assistant", text: "done" } },
            { event: result },
          ],
        ],
      },
    });
    function p0() {
      return "/nowhere";
    }
    const named = join(p.proj, "tickets", "01.md");
    const t0 = Date.now();
    const run = await p.start("ticket-writer", "run-2", {
      writes: [named],
      classify: async () => {
        throw new Error("a question must not reach a classifier or a person");
      },
    });
    expect(Date.now() - t0).toBeLessThan(20_000);
    expect(run.cancelled).toBeUndefined();
    const answers = p.launches().filter((l: any) => l.type === "answer");
    expect(answers.map((a: any) => [a.id, a.behavior])).toEqual([
      ["w1", "deny"],
      ["g1", "deny"],
      ["q1", "deny"],
    ]);
    expect(acts(run.logPath).map((a: any) => a.act)).toEqual(["ask", "deny", "ask", "deny", "ask", "deny"]);
    const [launch] = p.launches().filter((l: any) => l.type === "launch");
    const allowed: string[] = launch.args[launch.args.indexOf("--allowedTools") + 1].split(",");
    expect(allowed.filter((r) => r.startsWith("Write("))).toHaveLength(1);
    expect(allowed.some((r) => r.includes("other.md") || r.includes("git commit"))).toBe(false);
    expect(launch.args[launch.args.indexOf("--permission-mode") + 1]).toBe("dontAsk");
  }, 30_000);

  test("07.3 a silent writer is ended at the 5 second silence cap", async () => {
    const p = project({ "spec-writer": { replies: [[{ event: { type: "assistant" } }]], hang: true } });
    const run = await p.start("spec-writer", "run-s", { silenceMs: 5000, capMs: 600_000 });
    expect(run.cancelled).toBe("silence");
    expect(acts(run.logPath)[0]).toMatchObject({ act: "cancel", reason: "silence" });
  }, 40_000);

  test("07.4 a writer that never finishes is ended at the 5 second wall-clock cap", async () => {
    const chatter = Array.from({ length: 12 }, () => [{ event: { type: "assistant", text: "more" } }, { sleep: 1000 }]).flat();
    const p = project({ "ticket-writer": { replies: [chatter], hang: true } });
    const run = await p.start("ticket-writer", "run-c", { silenceMs: 600_000, capMs: 5000 });
    expect(run.cancelled).toBe("cap");
  }, 40_000);

  test("07.5 each writer session shows in the pipeline log with time and cost", async () => {
    const p = project({ "spec-writer": ok, "ticket-writer": ok });
    const spec = await p.start("spec-writer", "run-3");
    const tickets = await p.start("ticket-writer", "run-3");
    const raw = readFileSync(join(p.mapDir, "pipeline.jsonl"), "utf8");
    const { steps } = foldPipeline(raw);
    const lines = raw.trim().split("\n").map((l) => JSON.parse(l));
    for (const [r, name] of [[spec, "spec-writer"], [tickets, "ticket-writer"]] as const) {
      expect(lines.filter((l: any) => l.type === "step_started" && l.stepId === r.session && l.step === name && l.run === "run-3")).toHaveLength(1);
      expect(lines.filter((l: any) => l.type === "step_ended" && l.stepId === r.session && l.run === "run-3")).toHaveLength(1);
      const step = steps.find((s: any) => s.stepId === r.session);
      expect(step.run).toBe("run-3");
      expect(step.cost?.usd).toBe(0.25);
      expect(step.wallMs).toBeGreaterThanOrEqual(0);
    }
  });
});
