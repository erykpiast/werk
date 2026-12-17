// Helpers of the ui-board/03 plan-with-run-flag steps: a git target for the run and a scripted plan with idle builders.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planScript, type Project } from "./lib";

const result = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };

/** Makes a git target repository outside the project and sets it as the project's target. */
export function setTarget(p: Project) {
  const target = mkdtempSync(join(tmpdir(), "werk-held-target-"));
  writeFileSync(join(target, "Makefile"), "test:\n\tfalse\n");
  for (const args of [["init", "--quiet", "-b", "main"], ["add", "Makefile"], ["commit", "--quiet", "-m", "base"]]) {
    Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: target });
  }
  const r = p.run("target", target);
  if (r.code !== 0) throw new Error(`target: ${r.err}${r.out}`);
  return target;
}

/** A plan script for the subtree, with builders that answer with nothing so a run ends at once. */
export function scriptWithBuilders(cites: string) {
  const s = planScript(cites) as { roles: Record<string, unknown> };
  s.roles.builder = { replies: Array.from({ length: 12 }, () => [{ event: result }]) };
  return s;
}
