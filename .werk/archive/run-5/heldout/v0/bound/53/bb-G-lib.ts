// Helpers of the group G binders (31.x, 32.x, 35.x).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git, project, tmp, type Result } from "./bb-lib.ts";

export * from "./bb-lib.ts";

export function ticket(over: Partial<Record<"blocked_by" | "stories" | "build", string>> = {}): string {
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

/** Writes the tickets (and a spec) into a new folder and runs `werk ticket check` on it. */
export function checkFolder(files: Record<string, string>, spec?: string, folderArg?: string): Result & { folder: string } {
	const p = project();
	const base = tmp("bb-G-tickets-");
	const folder = join(base, "tickets");
	mkdirSync(folder);
	for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, `${name}.md`), text);
	const args = ["ticket", "check", folderArg ?? folder];
	if (spec !== undefined) {
		writeFileSync(join(base, "spec.md"), spec);
		args.push("--spec", join(base, "spec.md"));
	}
	return { folder, ...p.werk(...args) };
}

export { git, execFileSync };

import { existsSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { createPipelineWriter, pipelineLogPath, readPipelineLog } from "../src/pipelog/writer.ts";

/** A pipeline writer and reader on a scratch project, built on the real src/pipelog modules (no command line reads or writes this log yet). */
export function pipe() {
	const p = project();
	const logPath = pipelineLogPath(p.mapLog);
	return {
		p,
		logPath,
		dir: dirname(logPath),
		writer: createPipelineWriter(logPath),
		read: () => readPipelineLog(logPath),
		raw: () => (existsSync(logPath) ? readFileSync(logPath, "utf8") : ""),
	};
}

export const cost = (usd: number) => ({ usd, tokens: { input: 100, output: 50, cacheRead: 10, cacheWrite: 5 } });

/** A step that needs a real build: the product must offer a way to start one. Fails when no `build` verb exists. */
export function needBuild(id: string): never {
	const p = project();
	const r = p.werk("build", "--help");
	const text = r.out + r.err;
	console.error(`FAIL: ${id} needs a real build of a ticket; \`werk build\` gave exit ${r.code}: ${text.trim().slice(0, 200)}`);
	process.exit(1);
}
