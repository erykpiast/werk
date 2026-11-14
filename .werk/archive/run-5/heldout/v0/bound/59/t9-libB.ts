// Helpers of the slice of steps 05-07: cards as the person and the agent make them.
import { must, run, type Proj, werk } from "./t9-lib.ts";

/** Adds a card as a ghost. */
export function ghost(p: Proj, id: string, parent?: string, extra: string[] = []): void {
	run(p, ["add", id, "--title", `Title ${id}`, "--why", "because", "--body", `Body of ${id}`, ...(parent ? ["--parent", parent] : []), ...extra]);
}
/** Adds a card and accepts it as the person. */
export function real(p: Proj, id: string, parent?: string, extra: string[] = []): void {
	ghost(p, id, parent, extra);
	run(p, ["accept", id, "--actor", "you"]);
}
export const show = (p: Proj, id: string): string => {
	const r = werk(p, ["show", id]);
	must(r.code === 0, `show ${id} exits 0: ${r.all}`);
	return r.out;
};

import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
/** Makes a card decided: who decides me, a revisit criterion, status decided. */
export function decide(p: Proj, id: string, parent?: string): void {
	ghost(p, id, parent, ["--who", "me"]);
	run(p, ["accept", id, "--actor", "you"]);
	run(p, ["kill", id, "--form", "revisit"]);
	run(p, ["status", id, "decided"]);
}
/** Writes a chat log by hand into the project copy. */
export function chat(p: Proj, name: string, texts: string[]): void {
	const folder = join(p.dir, ".werk", "chats");
	mkdirSync(folder, { recursive: true });
	const rows = texts.map((text) => ({ speaker: "person", time: "2026-01-01T00:00:00Z", session: "6ae61be7", kind: "spoken", text }));
	appendFileSync(join(folder, `${name}.jsonl`), rows.map((r) => `${JSON.stringify(r)}\n`).join(""));
}
