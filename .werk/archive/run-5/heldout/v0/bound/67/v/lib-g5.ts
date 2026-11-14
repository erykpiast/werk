// Helpers of the tests for steps 13, 31, 32, 39 and 51.
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { boardLogPath } from "../../src/board/log-file.ts";
import { git, type Proj } from "./lib.ts";

export { done, must, ok, project, run, werk } from "./lib.ts";
export type { Proj };

export const nlines = (p: Proj) => readFileSync(p.log, "utf8").split("\n").filter(Boolean).length;
export const quotedCount = (p: Proj) => (readFileSync(p.log, "utf8").match(/"type":"quoted"/g) ?? []).length;

// --- chat logs (13) ---
export type Row = { speaker?: string; time?: string; session?: string; kind: string; text: string };
const meta = { time: "2026-01-01T00:00:00Z", session: "6ae61be7" };
export const spoken = (text: string, speaker = "person"): Row => ({ speaker, ...meta, kind: "spoken", text });
export const tool = (kind: "tool_call" | "tool_result", text: string): Row => ({ speaker: "agent", ...meta, kind, text });
export function chat(p: Proj, name: string, rows: Row[]) {
	const folder = join(p.dir, ".werk", "chats");
	mkdirSync(folder, { recursive: true });
	appendFileSync(join(folder, `${name}.jsonl`), rows.map((r) => `${JSON.stringify(r)}\n`).join(""));
}

// --- board (32, 51) ---
export const boardPath = (p: Proj) => boardLogPath(p.log, { WERK_USER_DIR: p.u });
/** Writes board events the way the planning stage does; the product has no command for it. */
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
export const doneTicket = (id: string) => [
	planned(id),
	{ type: "moved", id, to: "building", actor: "agent" },
	{ type: "moved", id, to: "merging", actor: "agent" },
	{ type: "moved", id, to: "done", actor: "agent" },
];
/** The indented lines under one column header of `ticket list`. */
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

// --- tickets (31) ---
export function ticketText(over: Partial<Record<"blocked_by" | "stories" | "build", string>> = {}): string {
	const v = { blocked_by: "", stories: "1", build: "A person signs in with a name and sees the start page.", ...over };
	return `title: A person can use the app
cites: map-reopen
blocked_by: ${v.blocked_by}
stories: ${v.stories}
touches: map view, decision log

## What to build

${v.build}

## Acceptance criteria

- [ ] The start page shows after sign in.

## Checks

- \`make test\`
`;
}
/** Writes the tickets (and a spec) to a fresh folder, and returns its path. */
export function ticketFolder(files: Record<string, string>, spec?: string): { base: string; folder: string; specPath?: string } {
	const base = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-v-tickets-")));
	const folder = join(base, "tickets");
	mkdirSync(folder);
	for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, `${name}.md`), text);
	let specPath: string | undefined;
	if (spec !== undefined) {
		specPath = join(base, "spec.md");
		writeFileSync(specPath, spec);
	}
	return { base, folder, specPath };
}

// --- repositories (39) ---
export function repo(branch = "main", commit = true): string {
	const d = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-v-repo-")));
	git(d, ["init", "-q", "-b", branch]);
	if (commit) {
		writeFileSync(join(d, "f.txt"), "x");
		git(d, ["add", "."]);
		git(d, ["commit", "-q", "-m", "first"]);
	}
	return d;
}
