// Group F helpers: build on bb-lib.ts.
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { git, repo, tmp } from "./bb-lib.ts";

export * from "./bb-lib.ts";

/** A copy of the base project (an initialised map) named `name`, as a git repo, inside a fresh parent. */
export function baseCopy(name: string, parent = tmp("bbF-")): string {
	const base = process.env.WERK_BASE;
	if (!base) {
		console.error("FAIL: WERK_BASE is not set");
		process.exit(1);
	}
	const dir = join(parent, name);
	cpSync(base, dir, { recursive: true });
	return dir;
}

/** A git repository with no map. */
export function bare(name: string, parent = tmp("bbF-")): string {
	return repo(parent, name);
}

export const projectUrl = (port: number, name: string) =>
	`http://127.0.0.1:${port}/p/${encodeURIComponent(name)}/`;

const ev = (e: object) => JSON.stringify(e);
/** Writes a map log by hand: the two roots plus the given cards. */
export function seedMap(
	dir: string,
	cards: { id: string; title: string; body?: string; ghost?: boolean; parent?: string }[],
	extra: object[] = [],
): void {
	mkdirSync(join(dir, ".werk"), { recursive: true });
	const lines = [
		ev({ type: "rooted", id: "what", title: "What we build", why: "w" }),
		ev({ type: "rooted", id: "how", title: "How we build it", why: "h" }),
		...cards.flatMap((c) => [
			ev({ type: "added", id: c.id, kind: "card", title: c.title, why: "", body: c.body ?? "", status: "open", parent: c.parent ?? "what" }),
			...(c.ghost ? [] : [ev({ type: "accepted", id: c.id })]),
		]),
		...extra.map(ev),
	];
	writeFileSync(join(dir, ".werk/log.jsonl"), `${lines.join("\n")}\n`);
}
export { git, basename };

