// Group E helpers: build on bb-lib.ts. Cards, decided cards, chat logs and a short rollup reader.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { check, finish, need, project as base, type Project } from "./bb-lib.ts";

export * from "./bb-lib.ts";
export { check, finish, need };

export type P = Project & {
	/** Runs a verb; `all` is out and err together. */
	run(...args: string[]): { code: number; out: string; err: string; all: string };
	/** A real, open card: add as a ghost, then accept. */
	card(id: string, extra?: string[]): void;
	/** A real card that is decided (who me, revisit kill criterion), unless `who` says otherwise. */
	decided(id: string, extra?: string[]): void;
	/** Writes lines to the chat log of a conversation. */
	chat(name: string, rows: object[]): void;
	logLines(): string[];
};

export function project(): P {
	const b = base();
	const p = b as P;
	p.run = (...args) => {
		const r = b.werk(...args);
		return { ...r, all: r.out + r.err };
	};
	p.card = (id, extra = []) => {
		const a = p.run("add", id, "--title", `Title of ${id}`, ...extra);
		need(a.code === 0, `add ${id}: ${a.all}`);
		const c = p.run("accept", id, "--actor", "you");
		need(c.code === 0, `accept ${id}: ${c.all}`);
	};
	p.decided = (id, extra = []) => {
		p.card(id, extra.includes("--who") ? extra : ["--who", "me", ...extra]);
		need(p.run("kill", id, "--form", "revisit").code === 0, `kill ${id}`);
		const s = p.run("status", id, "decided");
		need(s.code === 0, `decide ${id}: ${s.all}`);
	};
	p.chat = (name, rows) => {
		const folder = join(p.dir, ".werk", "chats");
		mkdirSync(folder, { recursive: true });
		appendFileSync(
			join(folder, `${name}.jsonl`),
			rows.map((r) => `${JSON.stringify(r)}\n`).join(""),
		);
	};
	p.logLines = () => p.map().split("\n").filter(Boolean);
	return p;
}

/** A spoken chat line with speaker, time and session. */
export const spoken = (text: string, over: object = {}) => ({
	speaker: "person",
	time: "2026-01-01T00:00:00Z",
	session: "6ae61be7",
	kind: "spoken",
	text,
	...over,
});
