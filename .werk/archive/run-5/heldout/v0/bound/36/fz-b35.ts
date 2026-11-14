// Helpers of the pipeline-log steps: a project with a planned ticket on the board, and a build of that ticket.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";
import { pipelineLogPath } from "../src/pipelog/writer.ts";
import { need, project, type Project } from "./fz-bun.ts";

export { check, finish, git } from "./fz-bun.ts";

export function ticketProject(): Project {
	const p = project();
	const path = boardLogPath(p.mapLog, p.env);
	mkdirSync(dirname(path), { recursive: true });
	appendFileSync(path, `${JSON.stringify({ type: "planned", id: "app/01", title: "Title app/01", blockers: [], column: "ready" })}\n`);
	return p;
}

/** The person starts a build of the ticket; it ends when the command ends. */
export function build(p: Project) {
	const r = p.werk("build", "app/01");
	need(!/unknown verb/.test(r.all), `the command line has a build operation: ${r.all.split("\n")[0]}`);
	return r;
}

export function events(p: Project): Record<string, any>[] {
	const path = pipelineLogPath(p.mapLog);
	if (!existsSync(path)) return [];
	return readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
