// The named behaviours of the run review session, with the scripted fake agent.
// See #build-run-review and #how-pipeline-seam.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freshProject } from "../../test/project";
import { openStore } from "../map/store";
import { reviewRun } from "./run-review-run";

const project = freshProject();
let work: string;
let script: string;
const launches = () =>
  existsLaunches()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { type: string; role: string; env: Record<string, string> });
const existsLaunches = () => {
  try {
    return readFileSync(`${script}.launches.jsonl`, "utf8");
  } catch {
    return "";
  }
};

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "werk-review-test-"));
  script = join(work, "script.json");
  process.env.WERK_AGENT_SCRIPT = script;
});
afterEach(() => {
  delete process.env.WERK_AGENT_SCRIPT;
  rmSync(work, { recursive: true, force: true });
});

const result = (text: string) => ({
  type: "result",
  total_cost_usd: 0.1,
  usage: { input_tokens: 1, output_tokens: 1 },
  result: text,
});

async function withCard() {
  await project.call(["add", "a", "--title", "A"]);
  return openStore(join(project.dir, ".werk"));
}

describe("reviewRun", () => {
  test("a run with no proposed card starts no review", async () => {
    const map = await withCard();
    writeFileSync(script, JSON.stringify({ roles: {} }));
    expect(await reviewRun(map, "run-1", [])).toBeUndefined();
    expect(launches()).toEqual([]);
  });

  test("one session lists the proposed cards and its grouped result is kept", async () => {
    const map = await withCard();
    const groups = [
      { theme: "T", cards: [{ id: "a", sentence: "Fine.", action: "kept" as const }] },
    ];
    writeFileSync(
      script,
      JSON.stringify({
        roles: { "run-review": { replies: [[{ event: result(JSON.stringify({ groups })) }]] } },
      }),
    );
    const outcome = await reviewRun(map, "run-1", ["a"]);
    expect(outcome).toEqual({ groups, ended: false });
    expect(launches().filter((l) => l.type === "launch" && l.role === "run-review")).toHaveLength(
      1,
    );
    const messages = readFileSync(`${script}.launches.jsonl`, "utf8");
    expect(messages).toContain("#a — A");
  });

  test("an accept that carries the review's session tag ends the session and drops its result", async () => {
    const map = await withCard();
    writeFileSync(
      script,
      JSON.stringify({ roles: { "run-review": { replies: [[]], hang: true } } }),
    );
    const done = reviewRun(map, "run-1", ["a"]);
    let session: string | undefined;
    for (let i = 0; i < 200 && session === undefined; i++) {
      await new Promise((r) => setTimeout(r, 50));
      session = launches().find((l) => l.role === "run-review")?.env.WERK_SESSION;
    }
    expect(session).toBeDefined();
    appendFileSync(
      join(project.dir, ".werk", "log.jsonl"),
      `${JSON.stringify({ type: "accepted", id: "a", session })}\n`,
    );
    expect(await done).toEqual({ ended: true });
  });
});
