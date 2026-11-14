// Pipeline-log steps: a project with a planned ticket, a target, and the build of the ticket.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { need, type Project, project, repo, seedPlanned, tmp } from "./hf-lib.ts";

export async function ticketProject(): Promise<Project> {
	const p = project();
	await seedPlanned(p);
	const t = p.werk("target", repo(tmp(), "target-repo"));
	need(t.code === 0, `werk target sets the target: ${t.all}`);
	return p;
}

/** Starts a build of the ticket and waits for it to end. */
export function build(p: Project) {
	const r = p.werk("build", "app/01");
	need(!/unknown verb|no verb|not a verb/i.test(r.all), `werk has a build operation: ${r.all.split("\n")[0]}`);
	return r;
}

export function events(p: Project): Record<string, any>[] {
	const path = join(p.dir, ".werk", "pipeline.jsonl");
	if (!existsSync(path)) return [];
	return readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
