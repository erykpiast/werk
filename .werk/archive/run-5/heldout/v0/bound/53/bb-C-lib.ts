// Helpers of the group C binders (tickets v0/05 to v0/08), on top of bb-lib.ts.
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish, need, project, type Project, type Result } from "./bb-lib.ts";

export { check, finish, need, project };
export type { Project, Result };

export const all = (r: Result) => r.out + r.err;

/** Runs a verb; stops the test when it does not exit 0. */
export function run(p: Project, ...args: string[]): Result {
	const r = p.werk(...args);
	need(r.code === 0, `werk ${args.join(" ")} exits 0, got ${r.code}: ${all(r)}`);
	return r;
}

export const lines = (p: Project) =>
	p.map().split("\n").filter(Boolean).length;

export const events = (p: Project) =>
	p.map().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);

export function add(p: Project, id: string, extra: string[] = []): void {
	run(p, "add", id, "--title", `Title of ${id}`, "--why", "because", "--body", `Body of ${id}`, ...extra);
}

export const accept = (p: Project, id: string) => run(p, "accept", id, "--actor", "you");

/** A real open card (added, then accepted by the person). */
export function real(p: Project, id: string, extra: string[] = []): void {
	add(p, id, extra);
	accept(p, id);
}

/** A real decided card: who is me, a revisit kill criterion, then the status move. */
export function decided(p: Project, id: string, extra: string[] = []): void {
	real(p, id, ["--who", "me", ...extra]);
	run(p, "kill", id, "--form", "revisit");
	run(p, "status", id, "decided");
}

/** Writes lines of a conversation chat log beside the map's log. */
export function chat(p: Project, name: string, rows: object[]): void {
	const folder = join(p.dir, ".werk", "chats");
	mkdirSync(folder, { recursive: true });
	appendFileSync(
		join(folder, `${name}.jsonl`),
		rows.map((r) => `${JSON.stringify(r)}\n`).join(""),
	);
}
export const chatRow = (text: string, over: object = {}) => ({
	speaker: "person",
	time: "2026-01-01T00:00:00Z",
	session: "6ae61be7",
	kind: "spoken",
	text,
	...over,
});
export const read = (path: string) => readFileSync(path, "utf8");
