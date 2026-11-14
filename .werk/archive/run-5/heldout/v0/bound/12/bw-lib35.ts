// Helpers of the pipeline log steps: a project with a planned ticket, a target and one check, and the start of a build.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";
import { git, need, ok, type Project, project, repo, tmp } from "./bw-lib.ts";

export const TICKET = "v0/01";

/** A project with a planned ticket on the board, a target repository and a ticket file with one check. */
export function planned(check = "true"): Project {
	const p = project();
	const mapLog = join(p.dir, ".werk", "log.jsonl");
	const log = boardLogPath(mapLog, p.env);
	mkdirSync(join(log, ".."), { recursive: true });
	appendFileSync(log, `${JSON.stringify({ type: "planned", id: TICKET, title: "A ticket", blockers: [], column: "ready" })}\n`);
	const dir = join(p.dir, ".werk", "tickets");
	mkdirSync(dir, { recursive: true });
	writeFileSync(
		join(dir, "01-a-ticket.md"),
		`title: A ticket\ncites: what\nblocked_by:\nstories: 1\ntouches: f.txt\n\n## What to build\nA file.\n\n## Acceptance criteria\n1. The file exists.\n\n## Checks\n- \`${check}\`\n`,
	);
	ok(p, "target", repo(tmp(), "target-repo"));
	return p;
}

/** The person starts a build of the ticket and the build ends. */
export function build(p: Project) {
	const r = p.werk("build", TICKET);
	need(r.code === 0, `the person starts a build of ${TICKET} and it ends (werk build): exit ${r.code}: ${r.err.split("\n")[0]}`);
	return r;
}

export const pipeLog = (p: Project) => join(p.dir, ".werk", "pipeline.jsonl");
export const events = (p: Project): Record<string, any>[] =>
	existsSync(pipeLog(p))
		? readFileSync(pipeLog(p), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
		: [];
export const status = (p: Project) => git(p.dir, "status", "--porcelain", "--untracked-files=all");
