// Helpers of the board, target and pipeline log steps (slice F).
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";
import { git, type Proj, tmp } from "./t9-lib.ts";

export const boardPath = (p: Proj) => boardLogPath(p.log, { WERK_USER_DIR: p.u });

/** Writes board events the way the planning stage does; the command line has no operation for that yet. */
export function seedBoard(p: Proj, events: object[]) {
	const path = boardPath(p);
	mkdirSync(dirname(path), { recursive: true });
	appendFileSync(path, events.map((e) => `${JSON.stringify(e)}\n`).join(""));
}
export const planned = (id: string, column: "ready" | "blocked" = "ready", reason?: string) => ({
	type: "planned",
	id,
	title: `Ticket ${id}`,
	blockers: [],
	column,
	...(reason ? { reason } : {}),
});
/** A ticket that went through a build and a merge. */
export const doneTicket = (id: string) => [
	planned(id),
	{ type: "moved", id, to: "building", actor: "agent" },
	{ type: "moved", id, to: "merging", actor: "agent" },
	{ type: "moved", id, to: "done", actor: "agent" },
];

/** The lines under one column header of `ticket list`. */
export function section(list: string, header: string): string[] {
	const lines = list.split("\n");
	const at = lines.findIndex((l) => l.startsWith(`${header} (`));
	if (at === -1) return [];
	const out: string[] = [];
	for (const l of lines.slice(at + 1)) {
		if (!l.startsWith("  ")) break;
		out.push(l);
	}
	return out;
}

/** A git repository on a named branch, with one commit unless told otherwise. */
export function repo(branch = "main", commit = true): string {
	const d = tmp();
	git(d, ["init", "-q", "-b", branch]);
	if (commit) {
		writeFileSync(join(d, "f.txt"), "x");
		git(d, ["add", "."]);
		git(d, ["commit", "-q", "-m", "first"]);
	}
	return d;
}
