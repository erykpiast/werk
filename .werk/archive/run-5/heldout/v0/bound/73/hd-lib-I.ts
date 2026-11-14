// Helpers of group I: ticket folders, board log, pipeline log.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";
import { ticketText } from "../tests/support/ticket-text.ts";
import { project, tmp, type Project, type Result } from "./hd-lib.ts";

export { ticketText };

export function ticketFolder(files: Record<string, string>): string {
	const dir = join(tmp("hd-tickets-"), "tickets");
	mkdirSync(dir, { recursive: true });
	for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
	return dir;
}

export const lines = (r: Result) => r.out.split("\n").filter((l) => l.trim() !== "");

/** The board log path of a project (the product's own function; the user dir is the project's). */
export function boardPath(p: Project): string {
	return boardLogPath(p.mapLog, p.env);
}

export function writeBoard(p: Project, events: unknown[]): string {
	const path = boardPath(p);
	mkdirSync(join(path, ".."), { recursive: true });
	writeFileSync(path, events.map((e) => `${JSON.stringify(e)}\n`).join(""));
	return path;
}

export const planned = (id: string, column: "ready" | "blocked" = "ready", reason?: string, title = `Title ${id}`) => ({
	type: "planned", id, title, blockers: [], column, ...(reason ? { reason } : {}),
});

export { project };
