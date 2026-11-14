import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** A valid ticket text; any header line or section can be replaced. */
export function ticket(over: Partial<Record<"title" | "cites" | "blocked_by" | "stories" | "touches" | "build" | "criteria" | "checks", string>> = {}): string {
	const v = {
		title: "A person can do the thing",
		cites: "some-card",
		blocked_by: "",
		stories: "1",
		touches: "map view",
		build: "A person presses a button and the card changes.",
		criteria: "- [ ] The card shows as changed.",
		checks: "- `make test`",
		...over,
	};
	return `title: ${v.title}\ncites: ${v.cites}\nblocked_by: ${v.blocked_by}\nstories: ${v.stories}\ntouches: ${v.touches}\n\n## What to build\n\n${v.build}\n\n## Acceptance criteria\n\n${v.criteria}\n\n## Checks\n\n${v.checks}\n`;
}

export function writeTickets(dir: string, files: Record<string, string>): string {
	const folder = join(dir, "tickets");
	mkdirSync(folder, { recursive: true });
	for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
	return folder;
}
