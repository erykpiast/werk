import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFileOf } from "../server/pipeline/held-out";
import { keptDir, runHeldOut } from "../server/pipeline/held-out-run";
import { createPortPool } from "../server/pipeline/ports";
import { freshenSteps } from "../server/pipeline/step-author";
import { CLEAN_REVIEW, PASS_GRADE, cleanup, git, setup, werk } from "./lib-b2";

setDefaultTimeout(120000);
afterAll(cleanup);

const STEP_A = "Given the thing\nWhen the user looks\nThen ok.txt shows";
const STEP_B = "Given b\nWhen c\nThen d";
const done = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };

describe("24", () => {
  test("24.4 a step author that fails to answer leaves the stale step not run", async () => {
    const c = await setup("b24", { makefile: "test:\n\t@test -f ok.txt\ne2e:\n\t@bun $(E2E_ARGS)\n" });
    const author = [
      [{ event: { ...done, result: JSON.stringify({ steps: [{ text: STEP_A, cards: ["a"] }, { text: STEP_B, cards: ["b"] }] }) } }],
    ];
    const roles = (a: object[][]) =>
      writeFileSync(
        c.script,
        JSON.stringify({ roles: { builder: { replies: [[{ edit: { path: "ok.txt", content: "yes\n" } }, { event: done }]] }, grader: { replies: Array.from({ length: 12 }, () => PASS_GRADE) }, reviewer: { replies: Array.from({ length: 12 }, () => CLEAN_REVIEW) }, "step-author": { replies: a } } }),
      );
    roles(author);
    for (const id of ["a", "b"]) {
      expect(werk(c, "add", id, "--title", id === "a" ? "Thing" : "Other", "--why", "w", "--status", "open", "--who", "you").code).toBe(0);
      expect(werk(c, "accept", id, "--actor", "you").code).toBe(0);
    }
    const tf = join(c.map, "plans", "app", "tickets", "01-thing.md");
    writeFileSync(tf, readFileSync(tf, "utf8").replace("cites: a", "cites: a, b"));
    expect(werk(c, "build", "app/1").code).toBe(0);
    const stored = () => JSON.parse(readFileSync(join(c.map, "steps", "app-1.json"), "utf8")) as { steps: { id: string; text: string }[] };
    expect(stored().steps).toHaveLength(2);

    // The card of the first step changes, and the step author does not answer the rewrite request.
    expect(werk(c, "retitle", "a", "Other thing").code).toBe(0);
    roles([[], []]);
    const card = (id: string) => ({ id, title: "x", why: "w", body: "", rejected: [] });
    const file = await freshenSteps({ mapDir: c.map, ticketId: "app/1", card, run: "r24", baseEnv: c.env });
    expect(file?.steps).toHaveLength(2);

    // The target holds a kept bound test for the unchanged step only.
    const kept = keptDir(c.map, "app/1");
    mkdirSync(kept, { recursive: true });
    writeFileSync(join(kept, testFileOf("s2")), "process.exit(0);\n");
    const commit = git(c.target, "rev-parse", "HEAD").trim();
    const first = Number(process.env.WERK_PORT_FIRST);
    const last = Number(process.env.WERK_PORT_LAST);
    const run = await runHeldOut({
      target: c.target,
      commit,
      ticketId: "app/1",
      steps: stored().steps as never,
      mapDir: c.map,
      run: "r24",
      baseEnv: { ...c.env, WERK_PORT_FIRST: String(first), WERK_PORT_LAST: String(last) },
      pool: createPortPool({ first, last }, Math.min(10, last - first + 1)),
      install: async () => ({ ok: true }),
    });
    const s1 = run.steps.find((s) => s.step === "s1");
    const s2 = run.steps.find((s) => s.step === "s2");
    expect(s1?.result).toBe("not-run");
    expect(s1?.result).not.toBe("green");
    expect(s1?.result).not.toBe("red");
    expect(s2?.result).toBe("green");
  });
});
