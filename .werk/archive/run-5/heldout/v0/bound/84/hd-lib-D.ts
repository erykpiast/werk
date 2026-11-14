import { readFileSync } from "node:fs";
import { check, finish, need, project, type Project } from "./hd-lib.ts";

export { check, finish, need, project };
export type { Project };
export const lines = (p: Project) => readFileSync(p.mapLog, "utf8").trim().split("\n");
export const ok = (p: Project, ...a: string[]) => {
	const r = p.werk(...a);
	need(r.code === 0, `werk ${a.join(" ")} exits 0, got ${r.code}: ${r.all}`);
	return r.all;
};
/** The person accepts a ghost. */
export const accept = (p: Project, id: string) => ok(p, "accept", id, "--actor", "you");
export const add = (p: Project, id: string, ...extra: string[]) => ok(p, "add", id, "--title", `Title of ${id}`, ...extra);
