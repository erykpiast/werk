// Helpers of group C: map steps (v0/07 ghosts, v0/08 decide check, v0/09 review marks).
import { check, need, type Project } from "./lib.ts";

export { check, finish, need, project } from "./lib.ts";

export const today = () => new Date().toISOString().slice(0, 10);

/** The first line of `werk show`, where the status shows, e.g. `card x  [proposed (ghost, open)]`. */
export const head = (p: Project, id: string): string => p.show(id).split("\n")[0] ?? "";
export const inMap = (p: Project, id: string): boolean => p.werk("show", id).code === 0;
export const isGhost = (p: Project, id: string): boolean => /ghost/.test(head(p, id));
export const isReal = (p: Project, id: string): boolean => inMap(p, id) && !isGhost(p, id);
export const isDecided = (p: Project, id: string): boolean => /decided\)?\]/.test(head(p, id));

/** Runs a setup call that must succeed. */
export function run(p: Project, ...args: string[]): string {
	const r = p.werk(...args);
	need(r.code === 0, `setup: werk ${args.join(" ")} exits 0, got ${r.code}: ${r.err}${r.out}`);
	return r.out;
}

export const ghostCard = (p: Project, id: string, title: string, parent?: string, extra: string[] = []) =>
	run(p, "add", id, "--title", title, ...(parent ? ["--parent", parent] : []), ...extra);
export const realCardOf = (p: Project, id: string, title: string, parent?: string, extra: string[] = []) => {
	ghostCard(p, id, title, parent, extra);
	run(p, "accept", id, "--actor", "you");
};

/** A real card decided by me, with a body, a revisit criterion and a reason on each basis link. Its parent is the root `what`. */
export function decided(p: Project, id: string, ...basis: string[]): void {
	run(p, "add", id, "--title", `Title of ${id}`, "--body", `Body of ${id}`, "--who", "me");
	run(p, "accept", id, "--actor", "you");
	for (const b of basis) run(p, "link", id, b, "--type", "depends_on", "--why", `${id} takes ${b}`);
	run(p, "kill", id, "--form", "revisit");
	run(p, "status", id, "decided");
}

/** Amend: the agent stages a new body with a new block; the person accepts it. */
export function amend(p: Project, id: string, sentence: string): void {
	run(p, "propose", id, "--ops", JSON.stringify([{ tag: "kept", old: `Body of ${id}` }, { tag: "new", new: sentence }]), "--sentence", sentence);
	run(p, "accept", id, "--actor", "you");
}

export const eventLines = (p: Project): string[] => p.map().split("\n").filter(Boolean);

export { check as ok };
