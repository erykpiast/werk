// Helpers of the pipeline-log steps: a project with one planned ticket and one check, a target, and the build of that ticket.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";
import { ticketsDirOf } from "../src/board/session.ts";
import { pipelineLogPath } from "../src/pipelog/writer.ts";
import { need, planned, project, type Project, repo, seed, tmp, writeFileSync } from "./ws-cli.ts";

export { check, finish, need } from "./ws-cli.ts";

export function ticketProject(check = "true"): Project {
	const p = project();
	seed(p, [planned("app/01")]);
	const folder = join(ticketsDirOf(boardLogPath(p.mapLog, p.env)), "app");
	mkdirSync(folder, { recursive: true });
	writeFileSync(
		join(folder, "01-first.md"),
		`title: Title app/01\ncites: how\nblocked_by: \nstories: 1\ntouches: app\n\n## What to build\n\nBuild it.\n\n## Acceptance criteria\n\n- [ ] It works.\n\n## Checks\n\n- \`${check}\`\n`,
	);
	need(p.werk("target", repo(tmp(), "target-repo")).code === 0, "werk target <repo> sets the target");
	return p;
}

/** Starts a build of the ticket; it needs a build operation on the command line. */
export function build(p: Project) {
	const r = p.werk("build", "app/01");
	need(!/unknown verb/i.test(r.all), `werk has a build operation: ${r.all.split("\n")[0]}`);
	need(r.code === 0, `werk builds app/01: code ${r.code} ${r.all.split("\n")[0]}`);
	return r;
}

export function events(p: Project): Record<string, unknown>[] {
	const path = pipelineLogPath(p.mapLog);
	if (!existsSync(path)) return [];
	return readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
export { dirname, existsSync, join, pipelineLogPath, readFileSync };
