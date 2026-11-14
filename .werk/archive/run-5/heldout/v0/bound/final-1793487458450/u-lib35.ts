// Helpers of the pipeline-log steps and of step 39.5: a project with a planned ticket, and a build of that ticket.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";
import { pipelineLogPath } from "../src/pipelog/writer.ts";
import { appCopy, copyBase, git, need, repo, tmp, werkIn, type App } from "./u-lib.ts";

export type Proj = { app: App; dir: string; home: string; mapLog: string; werk(...args: string[]): ReturnType<typeof werkIn> };

export function project(): Proj {
	const app = appCopy(false);
	const parent = tmp();
	const dir = copyBase(parent, "proj");
	const home = tmp("werk-uhome-");
	return { app, dir, home, mapLog: join(dir, ".werk", "log.jsonl"), werk: (...args) => werkIn(app, dir, { WERK_USER_DIR: home }, ...args) };
}

/** A planned ticket on the board of the project. */
export function plan(p: Proj, id = "app/01"): void {
	const path = boardLogPath(p.mapLog, { WERK_USER_DIR: p.home });
	mkdirSync(dirname(path), { recursive: true });
	appendFileSync(path, `${JSON.stringify({ type: "planned", id, title: `Title ${id}`, blockers: [], column: "ready" })}\n`);
}

/** The project's target: a git repository with a main branch. */
export function target(p: Proj): string {
	const r = repo(tmp(), "target-repo");
	const t = p.werk("target", r);
	need(t.code === 0, `werk target ${r}: ${t.all}`);
	return r;
}

/** Starts a build of the ticket; the step needs a build operation on the command line. */
export function build(p: Proj, id = "app/01", ...extra: string[]) {
	const r = p.werk("build", id, ...extra);
	need(r.code === 0 && !/unknown verb|unknown command/i.test(r.all), `werk build ${id} starts and ends: code ${r.code}: ${r.all.split("\n")[0]}`);
	return r;
}

export function events(p: Proj): Record<string, any>[] {
	const path = pipelineLogPath(p.mapLog);
	if (!existsSync(path)) return [];
	return readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
export { git, join, readFileSync, existsSync };
