// Helpers of the fx-35.* tests: a project with a planned ticket, a target, and a build started through the command line.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, gitRepo, type Proj, proj, tmp } from "./fx-lib.ts";

export const TICKET = "t1";

/** A project with one planned ticket (with one check) on the board and a target repository. */
export function withTicket(checkCommand = "true"): { p: Proj; target: string } {
	const p = proj();
	p.seedBoard({ type: "planned", id: TICKET, title: "Ticket one", blockers: [], column: "ready" });
	mkdirSync(join(p.dir, "tickets"), { recursive: true });
	writeFileSync(
		join(p.dir, "tickets", "01-ticket-one.md"),
		`# Ticket one\n\ntitle: Ticket one\ncites: what\nblocked_by:\nstories: 1\ntouches: src/a.ts\n\n## What to build\nA file.\n\n## Acceptance criteria\n- It exists.\n\n## Checks\n- \`${checkCommand}\`\n`,
	);
	const target = gitRepo(tmp(), "target");
	const t = p.werk("target", target);
	check(t.code === 0, `werk target ${target}: ${t.out}`);
	return { p, target };
}

/** Starts a build of the ticket; the build operation is `werk build <ticket>`. */
export function build(p: Proj, id = TICKET) {
	const r = p.werk("build", id);
	check(r.code === 0, `werk build ${id} exits 0: ${r.out.split("\n")[0]}`);
	return r;
}

export type Ev = Record<string, any>;
export const pipelinePath = (p: Proj) => join(p.dir, ".werk", "pipeline.jsonl");
export function events(p: Proj): Ev[] {
	const f = pipelinePath(p);
	check(existsSync(f), "the pipeline log exists");
	return existsSync(f)
		? readFileSync(f, "utf8")
				.split("\n")
				.filter(Boolean)
				.map((l) => JSON.parse(l))
		: [];
}
