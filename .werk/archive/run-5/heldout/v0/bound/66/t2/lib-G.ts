import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Project, project, sections } from "./lib.ts";
export { check, finish, need, sections, project } from "./lib.ts";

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

/** Makes a ticket folder inside a copy of the base project and runs `werk ticket check tickets` there. */
export function checkFolder(files: Record<string, string>, spec?: string) {
	const p = project();
	const folder = join(p.dir, "tickets");
	mkdirSync(folder);
	for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, `${name}.md`), text);
	const args = ["ticket", "check", "tickets"];
	if (spec !== undefined) {
		writeFileSync(join(p.dir, "spec.md"), spec);
		args.push("--spec", "spec.md");
	}
	const r = p.werk(...args);
	return { p, ...r, all: r.out + r.err };
}

export const lines = (s: string) => s.split("\n").filter((l) => l.trim() !== "");
export const failureLines = (out: string) => lines(out).filter((l) => !/^\d+ failures?$/.test(l));

export function board(p: Project) {
	return p.werk("ticket", "list");
}
export function planned(id: string, extra: object = {}) {
	return { type: "planned", id, title: `T ${id}`, blockers: [], column: "ready", ...extra };
}
