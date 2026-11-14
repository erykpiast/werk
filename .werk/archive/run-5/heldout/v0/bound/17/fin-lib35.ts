// Helpers of the pipeline-log steps: a project with a planned ticket, and the build of that ticket.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { appendFileSync, mkdirSync } from "node:fs";
import { boardLogPath } from "../src/board/log-file.ts";
import { pipelineLogPath } from "../src/pipelog/writer.ts";
import { check, need, project, type Project } from "./fin-lib.ts";

export function ticketProject(): Project {
	const p = project();
	const path = boardLogPath(p.mapLog, p.env);
	mkdirSync(dirname(path), { recursive: true });
	appendFileSync(path, `${JSON.stringify({ type: "planned", id: "app/01", title: "Title app/01", blockers: [], column: "ready" })}\n`);
	return p;
}

/** Starts a build of the ticket; the step needs a build verb on the command line. */
export function build(p: Project, ...extra: string[]) {
	const r = p.werk("build", "app/01", ...extra);
	need(r.code === 0 && !/unknown verb/.test(r.all), `werk starts a build of app/01: code ${r.code} ${r.all.split("\n")[0]}`);
	return r;
}

export function events(p: Project): Record<string, unknown>[] {
	const path = pipelineLogPath(p.mapLog);
	if (!existsSync(path)) return [];
	return readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
export { check, join };
