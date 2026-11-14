// Helpers of the pipeline-log steps (35.x) and of the target steps (39.5): a project with a planned ticket, a target, and a build of the ticket.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import {
	cleanEnv,
	ENTRY,
	PLUGIN,
	type Project,
	planned,
	project,
	ROOT,
	repo,
	ticketText,
	tmp,
} from "./v5-lib.ts";

export const FAKE_AGENT_BIN = join(ROOT, "tests", "fake-agent", "bin");

export const failures: string[] = [];
export function check(ok: unknown, msg: string): boolean {
	if (!ok) {
		failures.push(msg);
		console.error(`FAIL: ${msg}`);
	}
	return !!ok;
}
export function finish(): never {
	if (failures.length > 0) {
		console.error(`${failures.length} check(s) failed`);
		process.exit(1);
	}
	console.log("ok");
	process.exit(0);
}
/** Stops the test at once: later steps cannot run without this one. */
export function need(ok: unknown, msg: string): void {
	if (!ok) {
		console.error(`FAIL: ${msg}`);
		process.exit(1);
	}
}

export type Ticketed = Project & { target: string };

/** A project with a ticket "demo/01" on the board that has the given checks, and a target repository that is set. */
export function ticketProject(checks: string[] = ["true"]): Ticketed {
	const p = project();
	p.must("add", "demo-card", "--title", "Demo card", "--parent", "what");
	p.must("accept", "demo-card", "--actor", "you");
	p.ticketFile(
		"demo",
		"01-first.md",
		ticketText({
			title: "First",
			cites: "demo-card",
			checks: checks.map((c) => `- \`${c}\``).join("\n"),
		}),
	);
	p.board(planned("demo/01", "First"));
	const target = repo(tmp("werk-v5t-"), "target");
	p.must("target", target);
	return Object.assign(p, { target });
}

/** The command line of this checkout, with the fake agent first on the search list. */
export function werkWithAgent(p: Project, ...args: string[]) {
	const env = cleanEnv({
		...p.env,
		PATH: [FAKE_AGENT_BIN, ...(process.env.PATH ?? "").split(delimiter)].join(
			delimiter,
		),
	});
	const r = spawnSync("bun", ["--preload", PLUGIN, ENTRY, ...args], {
		cwd: p.dir,
		env,
		encoding: "utf8",
		timeout: 240000,
	});
	return { code: r.status ?? -1, out: `${r.stdout}${r.stderr}` };
}

/** Starts a build of the ticket and stops the test when the command line has no build operation. */
export function build(p: Project, id = "demo/01") {
	const r = werkWithAgent(p, "build", id);
	need(
		!/unknown verb/.test(r.out),
		`werk has no build operation: ${r.out.split("\n")[0]}`,
	);
	return r;
}

export type Ev = Record<string, unknown> & {
	type: string;
	step: string;
	run?: string;
	kind?: string;
};

export const pipelinePath = (p: Project) =>
	join(dirname(p.mapLog), "pipeline.jsonl");

export function events(p: Project): Ev[] {
	const path = pipelinePath(p);
	if (!existsSync(path)) return [];
	return readFileSync(path, "utf8")
		.split("\n")
		.filter(Boolean)
		.map((l) => JSON.parse(l) as Ev);
}
