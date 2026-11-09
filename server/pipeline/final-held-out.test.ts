// The named behaviours of the final held-out run. See #val-heldout-g2.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runFinalHeldOut } from "./final-held-out";
import type { HeldOutRequest, HeldOutResult } from "./held-out-run";
import { writeSteps } from "./step-author";

let work: string;
let target: string;
let mapDir: string;
let sha: string;

const git = (...args: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: target });

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "werk-final-held-"));
  target = join(work, "target");
  mapDir = join(work, ".werk");
  Bun.spawnSync(["mkdir", "-p", target]);
  git("init", "--quiet", "-b", "main");
  git("commit", "--quiet", "--allow-empty", "-m", "base");
  sha = git("rev-parse", "main").stdout.toString().trim();
});
afterEach(() => rmSync(work, { recursive: true, force: true }));

const step = (id: string, extra: object = {}) => ({
  id,
  text: `Given ${id}\nWhen x`,
  cards: {},
  ...extra,
});

describe("the final held-out run", () => {
  test("runs each ticket's steps on the main line's tip under the main line's run, and files nothing", async () => {
    writeSteps(mapDir, { ticket: "app/1", steps: [step("s1"), step("s2", { left: "gone" })] });
    writeSteps(mapDir, { ticket: "app/2", steps: [step("s1")] });
    const requests: HeldOutRequest[] = [];
    const result = await runFinalHeldOut({
      target,
      mapDir,
      tickets: ["app/1", "app/2", "app/3"],
      run: async (request): Promise<HeldOutResult> => {
        requests.push(request);
        return {
          bound: [],
          steps: request.steps.map((s) =>
            request.ticketId === "app/1"
              ? { step: s.id, result: "red", reason: "boom" }
              : { step: s.id, result: "not-run", reason: "no binder" },
          ),
        };
      },
    });
    expect(requests.map((r) => [r.ticketId, r.commit, r.run, r.steps.map((s) => s.id)])).toEqual([
      ["app/1", sha, `main-${sha}`, ["s1"]],
      ["app/2", sha, `main-${sha}`, ["s1"]],
    ]);
    expect(result).toEqual({
      ran: true,
      commit: sha,
      evidence: [
        { ticket: "app/1", step: "s1", result: "red", title: "Given s1", reason: "boom" },
        { ticket: "app/2", step: "s1", result: "not-run", title: "Given s1", reason: "no binder" },
      ],
    });
  });

  test("a run that throws leaves that ticket's steps not run, and the next ticket still runs", async () => {
    writeSteps(mapDir, { ticket: "app/1", steps: [step("s1")] });
    writeSteps(mapDir, { ticket: "app/2", steps: [step("s1")] });
    const result = await runFinalHeldOut({
      target,
      mapDir,
      tickets: ["app/1", "app/2"],
      run: async (request) => {
        if (request.ticketId === "app/1") throw new Error("worktree failed");
        return { bound: [], steps: [{ step: "s1", result: "green" }] };
      },
    });
    expect(result).toMatchObject({ ran: true });
    expect(result.ran && result.evidence.map((e) => [e.ticket, e.result])).toEqual([
      ["app/1", "not-run"],
      ["app/2", "green"],
    ]);
    expect(result.ran && result.evidence[0]?.reason).toContain("worktree failed");
  });

  test("a target with no main line runs nothing and says so", async () => {
    const result = await runFinalHeldOut({
      target: work,
      mapDir,
      tickets: ["app/1"],
      run: async () => {
        throw new Error("never called");
      },
    });
    expect(result).toEqual({ ran: false, reason: "the main line cannot be read" });
  });
});
