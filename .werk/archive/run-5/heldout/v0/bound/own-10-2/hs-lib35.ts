// Helpers for the pipeline log steps: a project with a target repository and one planned ticket on the board.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";
import { type Project, need, project, repo, tmp } from "./hs-lib.ts";

export const TICKET = "v0/01";

export function ticketProject(): Project {
	const p = project();
	const log = boardLogPath(p.mapLog, p.env);
	mkdirSync(dirname(log), { recursive: true });
	appendFileSync(log, `${JSON.stringify({ type: "planned", id: TICKET, title: "A ticket", blockers: [], column: "ready" })}\n`);
	const t = p.werk("target", repo(tmp(), "target-repo"));
	need(t.code === 0, `set the target repository: ${t.all}`);
	return p;
}

/** Starts a build of the ticket and ends when the build ends. The operation is `werk build <ticket>`. */
export function build(p: Project) {
	const r = p.werk("build", TICKET);
	need(!/unknown verb/.test(r.err), `the person can start a build: this checkout has no build operation (the job of v0/42): ${r.err.split("\n")[0]}`);
	return r;
}

export type Ev = Record<string, any>;

export function pipelineEvents(p: Project): Ev[] {
	const file = join(dirname(p.mapLog), "pipeline.jsonl");
	return existsSync(file)
		? readFileSync(file, "utf8")
				.split("\n")
				.filter(Boolean)
				.map((l) => JSON.parse(l))
		: [];
}
