import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { project, tmp, werk } from "./z-lib.ts";

export function ticket(
	over: Partial<Record<"blocked_by" | "stories" | "build", string>> = {},
): string {
	const v = {
		blocked_by: "",
		stories: "1",
		build: "A person signs in with a name and sees the start page.",
		...over,
	};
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

/** Writes the tickets (and a spec) into new folders and runs `werk ticket check` from the checkout root. */
export function checkFolder(files: Record<string, string>, spec?: string) {
	const proj = project();
	const base = tmp("werk-heldout-tickets-");
	const folder = join(base, "tickets");
	mkdirSync(folder);
	for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, `${name}.md`), text);
	const args = ["ticket", "check", folder];
	if (spec !== undefined) {
		writeFileSync(join(base, "spec.md"), spec);
		args.push("--spec", join(base, "spec.md"));
	}
	const init = werk(["init"], proj.env);
	if (init.code !== 0) throw new Error("werk init failed: " + init.out);
	return { folder, env: proj.env, ...werk(args, proj.env) };
}
