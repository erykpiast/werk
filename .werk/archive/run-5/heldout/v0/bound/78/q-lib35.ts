import { readFileSync } from "node:fs";
import { join } from "node:path";
import { foldPipelineLog } from "../src/pipelog/fold.ts";
import { type Proj, planned, project, repo, run, seedBoard, werk } from "./q-lib.ts";

/** A project with a target repository and one planned ticket; `werk build` is the build operation of v0/42. */
export function buildProject(): Proj {
	const p = project();
	seedBoard(p, [planned("app/01")]);
	run(p, ["target", repo()]);
	return p;
}
export const build = (p: Proj) => werk(p, ["build", "app/01"]);
export const pipelinePath = (p: Proj) => join(p.dir, ".werk/pipeline.jsonl");
export const readPipeline = (p: Proj) => { try { return readFileSync(pipelinePath(p), "utf8"); } catch { return ""; } };
export const folded = (p: Proj) => foldPipelineLog(readPipeline(p));
