// Helpers of the pipeline log steps: a copy of the base project with a planned ticket, a target and one check, and the start of a build.
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { delimiter, join } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";
import {
	copyBase,
	git,
	need,
	ROOT,
	type Run,
	repo,
	tmp,
	werkIn,
} from "./p3-lib.ts";

export const TICKET = "v0/01";

export type Planned = {
	dir: string;
	env: Record<string, string>;
	werk(...args: string[]): Run;
};

/** A scripted agent that finishes at once, whatever role the build gives it. */
const done = [
	{ event: { session_id: "sess-1", type: "system", subtype: "init" } },
	{
		event: {
			session_id: "sess-1",
			type: "result",
			subtype: "success",
			duration_ms: 10,
			total_cost_usd: 0.01,
			usage: { output_tokens: 5 },
		},
	},
];
const roles = ["builder", "pass", "session", "grader", "reviewer", "chat"];

/** A copy of the base project with a planned ticket on the board, a target repository and a ticket file with one check. */
export function planned(check = "true"): Planned {
	const { parent, dir, home } = copyBase();
	const scriptPath = join(parent, "fake-agent-script.json");
	writeFileSync(
		scriptPath,
		JSON.stringify({
			roles: Object.fromEntries(
				roles.map((r) => [
					r,
					{ replies: [done, done, done, done, done, done] },
				]),
			),
		}),
	);
	const env: Record<string, string> = {
		HOME: home,
		PATH: [
			join(ROOT, "tests/fake-agent/bin"),
			...(process.env.PATH ?? "").split(delimiter),
		].join(delimiter),
		WERK_USER_DIR: join(parent, "user"),
		WERK_FAKE_SCRIPT: scriptPath,
		WERK_OPEN: "true",
	};
	const log = boardLogPath(join(dir, ".werk", "log.jsonl"), env);
	mkdirSync(join(log, ".."), { recursive: true });
	appendFileSync(
		log,
		`${JSON.stringify({ type: "planned", id: TICKET, title: "A ticket", blockers: [], column: "ready" })}\n`,
	);
	const tickets = join(dir, ".werk", "tickets");
	mkdirSync(tickets, { recursive: true });
	writeFileSync(
		join(tickets, "01-a-ticket.md"),
		`title: A ticket\ncites: what\nblocked_by:\nstories: 1\ntouches: f.txt\n\n## What to build\nA file.\n\n## Acceptance criteria\n1. The file exists.\n\n## Checks\n- \`${check}\`\n`,
	);
	const p: Planned = { dir, env, werk: (...args) => werkIn(dir, env, ...args) };
	const t = p.werk("target", repo(tmp(), "target-repo"));
	need(t.code === 0, `werk target sets a target: ${t.err}${t.out}`);
	return p;
}

/** The person starts a build of the ticket and the build ends. */
export function build(p: Planned): Run {
	const r = p.werk("build", TICKET);
	need(
		r.code === 0,
		`the person starts a build of ${TICKET} and it ends (werk build): exit ${r.code}: ${r.err.split("\n")[0]}`,
	);
	return r;
}

export const pipeLog = (p: Planned) => join(p.dir, ".werk", "pipeline.jsonl");
export const events = (p: Planned): Record<string, unknown>[] =>
	existsSync(pipeLog(p))
		? readFileSync(pipeLog(p), "utf8")
				.split("\n")
				.filter(Boolean)
				.map((l) => JSON.parse(l))
		: [];
export const status = (p: Planned) =>
	git(p.dir, "status", "--porcelain", "--untracked-files=all");
