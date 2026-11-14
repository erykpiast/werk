// Helpers of the hl-* tests: a copy of the base project, this checkout's command line, a scripted fake agent.
import { execFileSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");
const entry = join(root, "src/cli/werk.ts");
const plugin = join(root, "scripts/verbs-plugin.ts");
const fakeAgent = join(root, "tests/fake-agent/bin");
export const tmp = (prefix = "werk-hl-") =>
	realpathSync(mkdtempSync(join(tmpdir(), prefix)));

const failures: string[] = [];
export function check(ok: unknown, msg: string): boolean {
	if (!ok) {
		failures.push(msg);
		console.error(`FAIL: ${msg}`);
	}
	return !!ok;
}
export function need(ok: unknown, msg: string): void {
	if (!ok) {
		console.error(`FAIL: ${msg}`);
		process.exit(1);
	}
}
export function finish(): never {
	if (failures.length > 0) {
		console.error(`${failures.length} check(s) failed`);
		process.exit(1);
	}
	console.log("ok");
	process.exit(0);
}

function cleanEnv(extra: Record<string, string>): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env))
		if (
			v !== undefined &&
			!k.startsWith("GIT_") &&
			!k.startsWith("WERK_") &&
			k !== "BUN_OPTIONS"
		)
			env[k] = v;
	return { ...env, ...extra };
}
export const git = (cwd: string, ...args: string[]) =>
	execFileSync("git", args, {
		cwd,
		env: cleanEnv({}),
		encoding: "utf8",
	}).trim();

export type Result = { code: number; all: string };
export type Proj = {
	dir: string;
	home: string;
	mapLog: string;
	werk(args: string[], env?: Record<string, string>): Result;
};

/** A copy of the base project in its own folder, with a first commit on main. */
export function project(): Proj {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(join(base, ".git"))) {
		console.error("FAIL: WERK_BASE is not set to a base project");
		process.exit(1);
	}
	const dir = join(tmp(), "proj");
	cpSync(base, dir, { recursive: true });
	git(dir, "config", "user.email", "t@example.com");
	git(dir, "config", "user.name", "t");
	writeFileSync(join(dir, "f.txt"), "x\n");
	git(dir, "add", ".");
	git(dir, "commit", "-q", "-m", "first");
	const home = tmp("werk-home-");
	return {
		dir,
		home,
		mapLog: join(dir, ".werk", "log.jsonl"),
		werk(args, env = {}) {
			const r = Bun.spawnSync(["bun", "--preload", plugin, entry, ...args], {
				cwd: dir,
				env: cleanEnv({ WERK_USER_DIR: home, ...env }),
				stdout: "pipe",
				stderr: "pipe",
				timeout: 120000,
			});
			return {
				code: r.exitCode ?? -1,
				all: r.stdout.toString() + r.stderr.toString(),
			};
		},
	};
}

/** Plans a ticket on the board by a hand-written event, and sets the project's target. */
export function readyTicket(p: Proj, id = "t1"): void {
	mkdirSync(join(p.home, "boards"), { recursive: true });
	const tdir = join(tmp(), "target");
	mkdirSync(tdir);
	git(tdir, "init", "-q", "-b", "main");
	git(tdir, "config", "user.email", "t@example.com");
	git(tdir, "config", "user.name", "t");
	writeFileSync(join(tdir, "a.txt"), "a\n");
	git(tdir, "add", ".");
	git(tdir, "commit", "-q", "-m", "first");
	const t = p.werk(["target", tdir]);
	need(t.code === 0, `werk target: ${t.all}`);
	const ls = p.werk(["ticket", "list"]);
	need(ls.code === 0, `ticket list: ${ls.all}`);
	// The board log is found by the product itself; the ticket is planned through a board event.
	const { boardLogPath } = require("../src/board/log-file.ts");
	writeFileSync(
		boardLogPath(p.mapLog, { WERK_USER_DIR: p.home }),
		`${JSON.stringify({ type: "planned", id, title: `T ${id}`, blockers: [], column: "ready" })}\n`,
		{ flag: "a" },
	);
}

export type Rec = {
	kind: string;
	role: string;
	args?: string[];
	env?: Record<string, string>;
	[k: string]: unknown;
};
/** The fake agent script and the record beside it. */
export function script(
	p: Proj,
	roles: Record<string, { replies: object[][] }>,
): string {
	const path = join(p.home, "fake-script.json");
	writeFileSync(path, JSON.stringify({ roles }));
	return path;
}
export const records = (path: string): Rec[] =>
	existsSync(`${path}.launches.jsonl`)
		? readFileSync(`${path}.launches.jsonl`, "utf8")
				.split("\n")
				.filter(Boolean)
				.map((l) => JSON.parse(l))
		: [];

/** Starts a build of a ticket through the command line, with the fake agent as the agent command. */
export function build(
	p: Proj,
	id: string,
	scriptPath: string,
	env: Record<string, string> = {},
	extra: string[] = [],
): Result {
	const r = p.werk(["build", id, ...extra], {
		WERK_FAKE_SCRIPT: scriptPath,
		WERK_AGENT_COMMAND: fakeAgent,
		PATH: `${join(root, "tests/fake-agent")}:${process.env.PATH}`,
		...env,
	});
	need(
		!/unknown verb|unknown command|Usage: werk/.test(r.all),
		`the command line has no build operation: ${r.all.split("\n")[0]}`,
	);
	return r;
}
export const flag = (args: unknown, name: string): string | undefined =>
	Array.isArray(args)
		? (args as string[])[(args as string[]).indexOf(name) + 1]
		: undefined;
export const sessionLog = (p: Proj): string => {
	const dir = join(p.dir, ".werk", "transcripts");
	if (!existsSync(dir)) return "";
	return require("node:fs")
		.readdirSync(dir)
		.map((f: string) => readFileSync(join(dir, f), "utf8"))
		.join("\n");
};
