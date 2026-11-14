import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";
import type { Project } from "./fin-lib.ts";

/** Seeds board events straight into the project's board log. */
export function seed(p: Project, events: object[]): void {
	const path = boardLogPath(p.mapLog, p.env);
	mkdirSync(dirname(path), { recursive: true });
	appendFileSync(path, events.map((e) => `${JSON.stringify(e)}\n`).join(""));
}
export const planned = (id: string) => ({ type: "planned", id, title: `Title ${id}`, blockers: [], column: "ready" });
export const mv = (id: string, to: string) => ({ type: "moved", id, to, actor: "builder" });
export const done = (id: string) => [planned(id), mv(id, "building"), mv(id, "merging"), mv(id, "done")];
