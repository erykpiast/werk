import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check, need, type Project, planned, project, seedBoard, targetRepo } from "./t1-lib.ts";

/** A project with a target and a planned ticket, and a build of the ticket started from the command line. */
export function built(): Project {
	const p = project();
	seedBoard(p, [planned("app/01")]);
	need(p.werk("target", targetRepo()).code === 0, "target set");
	const b = p.werk("build", "app/01");
	need(b.code === 0 && !/unknown verb/i.test(b.all), `werk starts a build of the ticket: ${b.code} ${b.all.slice(0, 200)}`);
	return p;
}
export const pipelineEvents = (p: Project): Record<string, unknown>[] => {
	try {
		return readFileSync(join(p.dir, ".werk", "pipeline.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
	} catch {
		return [];
	}
};
export { check };
