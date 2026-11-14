// Helpers of the held-out tests of ui-board/14 on the pipeline log fold: a project copied from the base, a pipeline log with scripted lines, and the product's own fold of it.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openPipelineLog } from "../server/pipeline/log";
import { project } from "./lib";

export { assert, check } from "./lib";

export const at = "2026-01-01T00:00:00.000Z";
export const cost = { usd: 0.5, tokens: { input: 3, output: 4, cacheRead: 0, cacheWrite: 0 } };
export const started = (stepId: string, step: string, extra: object = {}) => ({ type: "step_started", run: "b1", stepId, step, at, ...extra });
export const ended = (stepId: string, result = "green") => ({ type: "step_ended", run: "b1", stepId, at, wallMs: 1000, result, cost });

/** A project whose pipeline log holds exactly the given lines (a string is written as it is). */
export function withPipeline(lines: (object | string)[]) {
  const p = project();
  mkdirSync(join(p.dir, ".werk"), { recursive: true });
  const file = join(p.dir, ".werk", "pipeline.jsonl");
  writeFileSync(file, `${lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n")}\n`);
  return { p, file, fold: () => openPipelineLog(join(p.dir, ".werk")).read(), text: () => readFileSync(file, "utf8") };
}
