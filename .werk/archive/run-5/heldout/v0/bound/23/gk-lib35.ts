// Helpers of the pipeline-log and target steps: a project with a planned ticket, and the build of that ticket.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";
import { pipelineLogPath } from "../src/pipelog/writer.ts";
import { need, project, type Proj } from "./gk-lib.ts";

/** A project whose board holds the planned ticket app/01; `checkCommand` becomes its one check. */
export function ticketProject(checkCommand = "true"): Proj {
	const p = project();
	const path = boardLogPath(join(p.dir, ".werk", "log.jsonl"), { WERK_USER_DIR: p.home });
	mkdirSync(dirname(path), { recursive: true });
	appendFileSync(path, `${JSON.stringify({ type: "planned", id: "app/01", title: "Title app/01", blockers: [], column: "ready" })}\n`);
	mkdirSync(join(p.dir, "tickets", "app"), { recursive: true });
	writeFileSync(join(p.dir, "tickets", "app", "01-thing.md"), `title: Title app/01\n\n## What to build\nA thing.\n\n## Acceptance criteria\n- It works.\n\n## Checks\n\`\`\`\n${checkCommand}\n\`\`\`\n`);
	return p;
}

/** Starts a build of the ticket with this checkout's command line. */
export function build(p: Proj) {
	const r = p.werk("build", "app/01");
	need(r.code === 0 && !/unknown verb/.test(r.out), `werk starts a build of app/01: code ${r.code} ${r.out.split("\n")[0]}`);
	return r;
}

export function events(p: Proj): Record<string, any>[] {
	const path = pipelineLogPath(join(p.dir, ".werk", "log.jsonl"));
	if (!existsSync(path)) return [];
	return readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
