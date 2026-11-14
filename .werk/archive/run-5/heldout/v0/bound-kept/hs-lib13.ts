// Helpers of the 13.x held-out tests: a chat log written by hand into the copy of the base project.
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "./hs-lib.ts";

export type Row = { speaker?: string; time?: string; session?: string; kind: string; text: string };

export const spoken = (text: string, speaker = "person"): Row => ({
	speaker,
	time: "2026-01-01T00:00:00Z",
	session: "6ae61be7",
	kind: "spoken",
	text,
});

export function chat(p: Project, name: string, rows: Row[]): void {
	const folder = join(p.dir, ".werk", "chats");
	mkdirSync(folder, { recursive: true });
	appendFileSync(join(folder, `${name}.jsonl`), rows.map((r) => `${JSON.stringify(r)}\n`).join(""));
}

export const lines = (p: Project): number => readFileSync(p.mapLog, "utf8").split("\n").filter(Boolean).length;
export const quoted = (p: Project): number => (readFileSync(p.mapLog, "utf8").match(/"type":"quoted"/g) ?? []).length;
