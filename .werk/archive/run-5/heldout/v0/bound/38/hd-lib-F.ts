import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, need, project, type Project } from "./hd-lib.ts";
export { check, need, project, type Project };
export { finish } from "./hd-lib.ts";
export const me = (p: Project, ...a: string[]) => p.werk(...a, "--actor", "you");
export function log(p: Project): string { return readFileSync(p.mapLog, "utf8"); }
export function lines(p: Project): number { return log(p).split("\n").filter(Boolean).length; }
/** Writes a chat log by hand: one JSON line each. */
export function chat(p: Project, name: string, ls: object[]): void {
	const dir = join(p.dir, ".werk", "chats");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${name}.jsonl`), ls.map((l) => JSON.stringify(l)).join("\n") + "\n");
}
export const spoken = (speaker: string, text: string) => ({ speaker, time: "2026-01-01T10:00:00Z", session: "s1", kind: "spoken", text });
export const other = (kind: string, text: string) => ({ speaker: "agent", time: "2026-01-01T10:00:00Z", session: "s1", kind, text });
/** A real card with a plain add + accept. */
export function plain(p: Project, id: string, extra: string[] = []): void {
	need(p.werk("add", id, "--title", `Title of ${id}`, ...extra).code === 0, `add ${id}`);
	need(me(p, "accept", id).code === 0, `accept ${id}`);
}
/** A real card with its own title; decide it with who me when `decide` is true. */
export function titled(p: Project, id: string, title: string, extra: string[] = [], decide = false): void {
	need(p.werk("add", id, "--title", title, "--who", "me", ...extra).code === 0, `add ${id}`);
	need(me(p, "accept", id).code === 0, `accept ${id}`);
	if (decide) {
		need(p.werk("kill", id, "--form", "revisit").code === 0, `kill ${id}`);
		const s = p.werk("status", id, "decided");
		need(s.code === 0, `decide ${id}: ${s.all}`);
	}
}
