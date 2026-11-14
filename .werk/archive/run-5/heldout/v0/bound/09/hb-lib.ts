// Shared helpers of the binder's tests. Every test makes its own folders with mkdtemp and starts this checkout's own command line.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
	appendFileSync,
	chmodSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";

export const root = resolve(import.meta.dir, "..");
const entry = join(root, "src/cli/werk.ts");
const plugin = join(root, "scripts/verbs-plugin.ts");

export const real = (p: string) => realpathSync(p);
export const tmp = (prefix = "werk-bind-") =>
	real(mkdtempSync(join(tmpdir(), prefix)));

const failures: string[] = [];
/** A soft check: records the failure, goes on, and `finish` exits 1. */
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
/** A hard check: stops at once. */
export function need(ok: unknown, msg: string): void {
	if (!ok) {
		console.error(`FAIL: ${msg}`);
		process.exit(1);
	}
}

function cleanEnv(extra: Record<string, string>): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (
			v !== undefined &&
			!k.startsWith("GIT_") &&
			!k.startsWith("WERK_") &&
			k !== "BUN_OPTIONS"
		)
			env[k] = v;
	}
	return { ...env, ...extra };
}

export type Result = { code: number; out: string; err: string };

export function git(cwd: string, ...args: string[]): string {
	return execFileSync("git", args, {
		cwd,
		env: cleanEnv({}),
		encoding: "utf8",
	}).trim();
}

/** A git repository with a main branch and one commit. */
export function repo(
	parent: string,
	name: string,
	branch = "main",
	commit = true,
): string {
	const dir = join(parent, name);
	mkdirSync(dir, { recursive: true });
	git(dir, "init", "-q", "-b", branch);
	git(dir, "config", "user.email", "t@example.com");
	git(dir, "config", "user.name", "t");
	if (commit) {
		writeFileSync(join(dir, "f.txt"), "x\n");
		git(dir, "add", ".");
		git(dir, "commit", "-q", "-m", "first");
	}
	return real(dir);
}

export type Project = {
	dir: string;
	home: string;
	env: Record<string, string>;
	werk(...args: string[]): Result;
	/** The decision log of the project. */
	mapLog: string;
	boardLog: string;
	map(): string;
	show(id?: string): string;
	/** Appends board events written by hand. */
	seedBoard(...events: object[]): void;
};

/** A scratch project with a git repository and, unless said otherwise, an initialised map. */
export function project(opts: { init?: boolean } = {}): Project {
	const dir = repo(tmp(), "proj", "main", false);
	const home = tmp("werk-home-");
	const env = { WERK_USER_DIR: home };
	const mapLog = join(dir, ".werk", "log.jsonl");
	const p: Project = {
		dir,
		home,
		env,
		mapLog,
		boardLog: boardLogPath(mapLog, env),
		werk: (...args) => werkIn(dir, env, ...args),
		map: () => (existsSync(mapLog) ? readFileSync(mapLog, "utf8") : ""),
		show: (id) => {
			const r = werkIn(dir, env, "show", ...(id ? [id] : []));
			return r.out + r.err;
		},
		seedBoard(...events) {
			mkdirSync(join(home, "boards"), { recursive: true });
			for (const e of events)
				appendFileSync(p.boardLog, `${JSON.stringify(e)}\n`);
		},
	};
	if (opts.init !== false)
		need(p.werk("init").code === 0, "werk init works in the scratch project");
	return p;
}

export function werkIn(
	cwd: string,
	env: Record<string, string>,
	...args: string[]
): Result {
	const r = Bun.spawnSync(["bun", "--preload", plugin, entry, ...args], {
		cwd,
		env: cleanEnv(env),
		stdout: "pipe",
		stderr: "pipe",
		timeout: 60000,
	});
	return {
		code: r.exitCode ?? -1,
		out: r.stdout.toString(),
		err: r.stderr.toString(),
	};
}

/** Adds a card as a ghost and has the person accept it, so it is a real, open card. */
export function realCard(p: Project, id: string, extra: string[] = []): void {
	const a = p.werk("add", id, "--title", `Title of ${id}`, ...extra);
	need(a.code === 0, `add ${id}: ${a.err}`);
	const b = p.werk("accept", id, "--actor", "you");
	need(b.code === 0, `accept ${id}: ${b.err}`);
}

/** Board events that plan a ticket and then take it to done. */
export function doneTicket(p: Project, id: string): void {
	p.seedBoard(
		{ type: "planned", id, title: `T ${id}`, blockers: [], column: "ready" },
		{ type: "moved", id, to: "building", actor: "agent" },
		{ type: "moved", id, to: "merging", actor: "agent" },
		{ type: "moved", id, to: "done", actor: "agent" },
	);
}

export function plannedTicket(
	p: Project,
	id: string,
	extra: object = {},
): void {
	p.seedBoard({
		type: "planned",
		id,
		title: `T ${id}`,
		blockers: [],
		column: "ready",
		...extra,
	});
}

// ---- the server ----

export type Serve = {
	proc: ChildProcess;
	port: number;
	url: string;
	output(): string;
	stop(): Promise<void>;
};

export function serveEnv(
	home: string,
	extra: Record<string, string> = {},
): Record<string, string> {
	return { WERK_USER_DIR: home, BUN_OPTIONS: `--preload ${plugin}`, ...extra };
}

/** Starts `werk serve --port 0` in a folder. Resolves when the server says where it listens. */
export async function serve(
	cwd: string,
	env: Record<string, string>,
	opts: { entryFile?: string; port?: boolean } = {},
): Promise<Serve> {
	const proc = spawn("bun", [opts.entryFile ?? entry, "serve", "--port", "0"], {
		cwd,
		env: cleanEnv(env),
		stdio: ["ignore", "pipe", "pipe"],
	});
	let output = "";
	proc.stdout?.on("data", (c) => {
		output += c;
	});
	proc.stderr?.on("data", (c) => {
		output += c;
	});
	const started = Date.now();
	let port = 0;
	while (Date.now() - started < 30000) {
		const m = output.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) {
			port = Number(m[1]);
			break;
		}
		if (proc.exitCode !== null) break;
		await Bun.sleep(50);
	}
	const s: Serve = {
		proc,
		port,
		url: `http://127.0.0.1:${port}`,
		output: () => output,
		stop: () => stopProc(proc),
	};
	if (!port) {
		await s.stop();
		throw new Error(
			`werk serve did not start (exit ${proc.exitCode}): ${output}`,
		);
	}
	return s;
}

export async function stopProc(proc: ChildProcess): Promise<void> {
	if (proc.pid === undefined) return;
	const kids = Bun.spawnSync(["pgrep", "-P", String(proc.pid)])
		.stdout.toString()
		.split("\n")
		.filter(Boolean);
	const exited = new Promise<void>((r) => proc.once("exit", () => r()));
	if (proc.exitCode === null) proc.kill("SIGTERM");
	await Promise.race([exited, Bun.sleep(4000)]);
	for (const k of kids) {
		try {
			process.kill(Number(k), "SIGKILL");
		} catch {}
	}
	try {
		proc.kill("SIGKILL");
	} catch {}
}

/** Runs the command line to its end (for a second start) and collects its output. */
export function runToEnd(
	cwd: string,
	env: Record<string, string>,
	args: string[],
	ms = 30000,
	entryFile = entry,
): Promise<{ code: number | null; out: string; timedOut: boolean }> {
	return new Promise((resolveRun) => {
		const proc = spawn("bun", [entryFile, ...args], {
			cwd,
			env: cleanEnv(env),
			stdio: ["ignore", "pipe", "pipe"],
		});
		let out = "";
		proc.stdout?.on("data", (c) => {
			out += c;
		});
		proc.stderr?.on("data", (c) => {
			out += c;
		});
		const timer = setTimeout(async () => {
			await stopProc(proc);
			resolveRun({ code: null, out, timedOut: true });
		}, ms);
		proc.on("exit", (code) => {
			clearTimeout(timer);
			resolveRun({ code, out, timedOut: false });
		});
	});
}

/** A program that records its first argument, for the browser opener setting. */
export function opener(dir: string): { program: string; log: string } {
	const log = join(dir, "opened.txt");
	const program = join(dir, "opener.sh");
	writeFileSync(program, `#!/bin/sh\necho "$1" >> "${log}"\n`);
	chmodSync(program, 0o755);
	return { program, log };
}

export async function getJson(
	url: string,
): Promise<{ status: number; body: unknown }> {
	const r = await fetch(url);
	const text = await r.text();
	try {
		return { status: r.status, body: JSON.parse(text) };
	} catch {
		return { status: r.status, body: text };
	}
}

export function tokenOf(html: string): string {
	return html.match(/<meta name="werk-token" content="([^"]*)"/)?.[1] ?? "";
}

/** A copy of this checkout's source that can stand in for "the werk checkout". */
export function checkoutCopy(): { dir: string; entry: string } {
	const dir = tmp("werk-checkout-");
	for (const name of [
		"src",
		"scripts",
		"package.json",
		"bunfig.toml",
		"tsconfig.json",
		".bun-version",
		"client",
		"Makefile",
	]) {
		if (existsSync(join(root, name)))
			cpSync(join(root, name), join(dir, name), { recursive: true });
	}
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	git(dir, "init", "-q", "-b", "main");
	return { dir, entry: join(dir, "src/cli/werk.ts") };
}

/** The rows of each section of `werk ticket list`, by section name. */
export function sections(out: string): Record<string, string[]> {
	const found: Record<string, string[]> = {};
	let at = "";
	for (const line of out.split("\n")) {
		const head = line.match(/^(\w+) \(\d+\)$/);
		if (head) {
			at = head[1] as string;
			found[at] = [];
		} else if (at && line.startsWith("  ")) found[at]?.push(line.trim());
	}
	return found;
}

/** A card decided by me with a revisit criterion; its basis cards are linked with a reason each. */
export function decided(p: Project, id: string, basis: string[] = [], extra: string[] = []): void {
	need(p.werk("add", id, "--title", `T ${id}`, "--who", "me", ...extra).code === 0, `add ${id}`);
	need(p.werk("accept", id, "--actor", "you").code === 0, `accept ${id}`);
	for (const b of basis) need(p.werk("link", id, b, "--type", "depends_on", "--why", `${id} takes ${b}`).code === 0, `link ${id} ${b}`);
	need(p.werk("kill", id, "--form", "revisit").code === 0, `kill ${id}`);
	const s = p.werk("status", id, "decided");
	need(s.code === 0, `decide ${id}: ${s.err}${s.out}`);
}

/** The person's amend of a decided card: the agent proposes new words, the person accepts. The operation belongs to v0/10 and does not exist yet. */
export function amend(p: Project, id: string, sentence: string): string {
	const a = p.werk("amend", id, "--body", sentence);
	if (a.code !== 0) return `amend ${id}: ${a.err}${a.out}`.trim();
	const b = p.werk("accept", id, "--actor", "you");
	if (b.code !== 0) return `accept the amend of ${id}: ${b.err}${b.out}`.trim();
	return "";
}
