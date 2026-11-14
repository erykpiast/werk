import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { foldPipeline } from "../server/pipeline/fold";
import { boardEvents, cleanup, git, made, pipelineText, root, setup, werk } from "./lib-bind";

setDefaultTimeout(120000);
afterAll(cleanup);

describe("07", () => {
  test("07.1 a finished step shows its start, end, cost and result as one step", async () => {
    const c = await setup("b07a");
    expect(existsSync(join(c.map, "pipeline.jsonl"))).toBe(false);
    const r = werk(c, "build", "app/1");
    expect(r.code).toBe(0);
    const started = boardEvents(c).find((e) => e.type === "build_started") as Record<string, any>;
    const run = started.build as string;
    const lines = pipelineText(c)
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Record<string, any>);
    const builder = lines.filter(
      (e) =>
        e.step === "builder" || (typeof e.stepId === "string" && e.stepId.startsWith("builder-")),
    );
    const kinds = builder.map((e) => e.type);
    expect(kinds).toContain("step_started");
    expect(kinds).toContain("step_ended");
    for (const e of builder) expect(e.run).toBe(run);
    const fold = foldPipeline(pipelineText(c));
    expect(fold.setAside).toEqual([]);
    const steps = fold.steps.filter((s) => s.step === "builder");
    expect(steps).toHaveLength(1);
    const s = steps[0];
    expect(s.run).toBe(run);
    expect(typeof s.wallMs).toBe("number");
    expect(s.result).toBeString();
    expect(s.cost?.usd).toBe(0.25);
    expect(s.cost?.tokens).toEqual({ input: 11, output: 7, cacheRead: 5, cacheWrite: 3 });
  });

  test("07.5 a build on a tree with an uncommitted change records the commit and a hash", async () => {
    const c = await setup("b07b");
    // A scratch copy of this checkout at the same commit, with one uncommitted change in the pipeline code.
    const copy = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-b07copy-")));
    made.push(copy);
    const sha = git(root, "rev-parse", "HEAD").trim();
    git(copy, "init", "--quiet");
    git(copy, "fetch", "--quiet", root, sha);
    git(copy, "checkout", "--quiet", "--detach", sha);
    symlinkSync(join(root, "node_modules"), join(copy, "node_modules"));
    const marker = "// held-out uncommitted change 07.5";
    appendFileSync(join(copy, "server", "pipeline", "ports.ts"), `\n${marker}\n`);
    expect(git(copy, "status", "--porcelain")).toContain("ports.ts");
    const proc = Bun.spawnSync(
      [process.execPath, join(copy, "server", "cli", "main.ts"), "build", "app/1"],
      { cwd: c.dir, env: c.env },
    );
    const out = proc.stdout.toString() + proc.stderr.toString();
    // not refused
    expect(out).toContain("build ");
    expect(out).not.toMatch(/uncommitted|refus/i);
    expect(proc.exitCode).toBe(0);
    const boardStamp = (
      boardEvents(c).find((e) => e.type === "build_started") as Record<string, any>
    ).stamp;
    expect(boardStamp.commit).toBe(sha);
    expect(boardStamp.hash).toBeString();
    expect(readFileSync(join(c.map, "patches", `${boardStamp.hash}.patch`), "utf8")).toContain(marker);
    const fold = foldPipeline(pipelineText(c));
    const stamps = fold.steps.map((s) => s.stamp).filter((s) => s !== undefined);
    // the stamp is in the pipeline log
    expect(stamps.length).toBeGreaterThan(0);
    const stamp = stamps[0] as { commit: string; hash?: string };
    expect(stamp.commit).toBe(sha);
    expect(stamp.hash).toBeString();
    const patch = join(c.map, "patches", `${stamp.hash}.patch`);
    expect(existsSync(patch)).toBe(true);
    expect(readFileSync(patch, "utf8")).toContain(marker);
  });
});
