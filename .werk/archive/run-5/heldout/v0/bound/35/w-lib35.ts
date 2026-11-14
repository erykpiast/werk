import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { foldPipelineLog } from "../src/pipelog/fold.ts";
import { check, planTicket, project, werk } from "./w-lib.ts";

/** A project with one ticket on the board and one check; the build is started with this checkout's own `werk build`. */
export function buildProject(checkCommand: string): string {
	const d = project();
	mkdirSync(join(d, "tickets"), { recursive: true });
	writeFileSync(
		join(d, "tickets", "01-login.md"),
		`title: A person can log in
cites: login
blocked_by:
stories: 1
touches: login screen

## What to build

A person logs in with a password.

## Acceptance criteria

- [ ] A person with a password reaches the home page.

## Checks

- \`${checkCommand}\`
`,
	);
	planTicket(d, "v0/01");
	return d;
}

export function build(d: string) {
	const r = werk(d, ["build", "v0/01"]);
	check(r.code !== 2, "werk build can be called (exit 2 means the call cannot be read): " + r.out.split("\n").slice(0, 2).join(" "));
	return r;
}

export const pipelinePath = (d: string) => join(d, ".werk", "pipeline.jsonl");

export function readSteps(d: string) {
	check(existsSync(pipelinePath(d)), "the pipeline log exists at " + pipelinePath(d));
	return foldPipelineLog(readFileSync(pipelinePath(d), "utf8"));
}
