// Held-out steps of build/18: a red check read against the base commit, at the command line with
// the scripted agent. The pipeline view reads /api/board.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  boardEvents,
  type Ctx,
  cleanup,
  edit,
  launches,
  okReply,
  pipelineEvents,
  root,
  setup,
  werk,
} from "./lib-bind";

setDefaultTimeout(180000);
afterAll(cleanup);

const res = (extra: Record<string, unknown> = {}) => ({
  type: "result",
  total_cost_usd: 0.1,
  usage: { input_tokens: 1, output_tokens: 1 },
  ...extra,
});
const verdict = (line: string, score: number) => ({ line, score, gap: "" });
const PASS = [
  { event: res({ result: JSON.stringify({ verdicts: [verdict("c1", 4), verdict("scope", 5)] }) }) },
];
const NO_FINDINGS = [{ event: res({ result: JSON.stringify({ findings: [] }) }) }];

async function build(prefix: string, makefile: string, builder: object[][], cap = "1") {
  const c = await setup(prefix, { makefile, builder });
  writeFileSync(
    c.script,
    JSON.stringify({
      roles: {
        builder: { replies: builder },
        grader: { replies: Array.from({ length: 8 }, () => PASS) },
        reviewer: { replies: Array.from({ length: 8 }, () => NO_FINDINGS) },
      },
    }),
  );
  const run = werk(c, "build", "app/1", "--cap", cap);
  return { c, run };
}
const passes = (c: Ctx) => boardEvents(c).filter((e) => e.type === "pass_recorded");
const roleLaunches = (c: Ctx, role: string) =>
  launches(c).filter((l) => l.type === "launch" && l.role === role);
const mainChecks = (c: Ctx) =>
  pipelineEvents(c).filter((e) => e.type === "step_started" && String(e.run).startsWith("main-"));

const ALWAYS_RED = `test:\n\t@echo "(fail) checkout totals"; exit 1\n`;
const LOGIN_RED = `test:\n\t@echo "(fail) checkout totals"; if [ -f login.txt ]; then echo "(fail) login form"; fi; exit 1\n`;
const EXHAUSTED = `test:\n\t@echo "(fail) checkout totals"; echo "sh: fork: no processes left"; exit 1\n`;

describe("build/18", () => {
  test("18.1 an inherited red test does not fail the pass", async () => {
    const { c, run } = await build("b18-1", ALWAYS_RED, [okReply(edit("ok.txt", "yes\n"))]);
    expect(run.code).toBe(0);
    const [p] = passes(c);
    expect(p?.result).toBe("green");
    expect(p?.masked).toEqual(["checkout totals"]);
    expect(roleLaunches(c, "grader")).toHaveLength(1);
    expect(roleLaunches(c, "reviewer")).toHaveLength(1);
    // The check step of the candidate is not left red in the pipeline log.
    const ends = pipelineEvents(c).filter(
      (e) => e.type === "step_ended" && !String(e.run).startsWith("main-") && e.gate === "test",
    );
    expect(ends).toHaveLength(0);
  });

  test("18.2 a test red only on the candidate fails the pass as code", async () => {
    const { c } = await build("b18-2", LOGIN_RED, [okReply(edit("login.txt", "x\n"))]);
    const [p] = passes(c);
    expect(p?.result).toBe("red");
    expect(p?.class).toBe("code");
    expect(roleLaunches(c, "grader")).toHaveLength(0);
  });

  test("18.3 two builds on the same base commit run the base check once", async () => {
    const c1 = await setup("b18-3", { makefile: ALWAYS_RED, tickets: ["app/1", "app/2"] });
    writeFileSync(
      c1.script,
      JSON.stringify({
        roles: {
          builder: { replies: [okReply(edit("ok.txt", "yes\n")), okReply(edit("ok.txt", "yes\n"))] },
          grader: { replies: Array.from({ length: 8 }, () => PASS) },
          reviewer: { replies: Array.from({ length: 8 }, () => NO_FINDINGS) },
        },
      }),
    );
    // One process builds both tickets, so the cache is shared: the build verb takes one ticket, so
    // two builds start at the same time in two processes only share the log.
    const [a, b] = await Promise.all([
      Bun.spawn([process.execPath, join(root, "server", "cli", "main.ts"), "build", "app/1", "--cap", "1"], {
        cwd: c1.dir,
        env: c1.env,
        stdout: "pipe",
        stderr: "pipe",
      }).exited,
      Bun.spawn([process.execPath, join(root, "server", "cli", "main.ts"), "build", "app/2", "--cap", "1"], {
        cwd: c1.dir,
        env: c1.env,
        stdout: "pipe",
        stderr: "pipe",
      }).exited,
    ]);
    expect([a, b].length).toBe(2);
    expect(passes(c1)).toHaveLength(2);
    expect(mainChecks(c1)).toHaveLength(1);
    expect(passes(c1).every((p) => p.masked?.[0] === "checkout totals")).toBe(true);
  });

  test("18.4 an exhausted machine is not compared with the base", async () => {
    const { c } = await build("b18-4", EXHAUSTED, [okReply(edit("ok.txt", "yes\n"))]);
    const [p] = passes(c);
    expect(p?.result).toBe("red");
    expect(p?.class).toBe("env");
    expect(mainChecks(c)).toHaveLength(0);
  });
});
