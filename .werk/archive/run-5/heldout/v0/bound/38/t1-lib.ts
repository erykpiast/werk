// Helpers of the t1 held-out tests: copy the base project, start this checkout's own command line.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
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

export const root = resolve(import.meta.dir, "..");
export const entry = join(root, "src/cli/werk.ts");
export const plugin = join(root, "scripts/verbs-plugin.ts");
export const tmp = (prefix = "werk-t1-") =>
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
	if (failures.length) {
		console.error(`${failures.length} check(s) failed`);
		process.exit(1);
	}
	console.log("ok");
	process.exit(0);
}

export function cleanEnv(
	extra: Record<string, string> = {},
): Record<string, string> {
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

export function git(cwd: string, ...args: string[]): string {
	return execFileSync("git", args, {
		cwd,
		env: cleanEnv(),
		encoding: "utf8",
	}).trim();
}

export type Result = { code: number; out: string; err: string; all: string };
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
	const out = r.stdout.toString();
	const err = r.stderr.toString();
	return { code: r.exitCode ?? -1, out, err, all: out + err };
}

export type Project = {
	dir: string;
	home: string;
	env: Record<string, string>;
	mapLog: string;
	werk(...a: string[]): Result;
};
/** A copy of the base project in a folder of its own. */
export function project(name = "proj"): Project {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(join(base, ".git"))) {
		console.error("FAIL: WERK_BASE is not set to a base project");
		process.exit(1);
	}
	const dir = join(tmp(), name);
	cpSync(base, dir, { recursive: true });
	const home = tmp("werk-t1-home-");
	const env = { WERK_USER_DIR: home };
	return {
		dir: realpathSync(dir),
		home,
		env,
		mapLog: join(dir, ".werk", "log.jsonl"),
		werk: (...a) => werkIn(dir, env, ...a),
	};
}
export const lineCount = (p: Project) =>
	readFileSync(p.mapLog, "utf8").split("\n").filter(Boolean).length;

/** A real card: add, then the person accepts. */
export function realCard(
	p: Project,
	id: string,
	title: string,
	extra: string[] = [],
) {
	need(p.werk("add", id, "--title", title, ...extra).code === 0, `add ${id}`);
	const a = p.werk("accept", id, "--actor", "you");
	need(a.code === 0, `accept ${id}: ${a.all}`);
}

export function chat(
	p: Project,
	name: string,
	texts: { speaker: string; text: string }[],
) {
	const dir = join(p.dir, ".werk", "chats");
	mkdirSync(dir, { recursive: true });
	writeFileSync(
		join(dir, `${name}.jsonl`),
		texts
			.map((t) =>
				JSON.stringify({
					speaker: t.speaker,
					time: "2026-01-01T10:00:00Z",
					session: "s1",
					kind: "spoken",
					text: t.text,
				}),
			)
			.join("\n") + "\n",
	);
}

// ---- server ----
export type Serve = {
	proc: ChildProcess;
	port: number;
	url: string;
	output(): string;
	stop(): Promise<void>;
};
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
/** Starts `werk serve --port 0` of this checkout (or of `entryFile`). */
export async function serve(
	cwd: string,
	env: Record<string, string>,
	entryFile = entry,
	pluginFile = plugin,
): Promise<Serve> {
	const proc = spawn(
		"bun",
		["--preload", pluginFile, entryFile, "serve", "--port", "0"],
		{ cwd, env: cleanEnv({ BUN_OPTIONS: `--preload ${pluginFile}`, ...env }), stdio: ["ignore", "pipe", "pipe"] },
	);
	let output = "";
	proc.stdout?.on("data", (c) => (output += c));
	proc.stderr?.on("data", (c) => (output += c));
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

/** A copy of this checkout's source that stands in for "the werk checkout". */
export function checkoutCopy(): { dir: string; entry: string; plugin: string } {
	const dir = join(tmp("werk-t1-checkout-"), "werkcopy");
	mkdirSync(dir, { recursive: true });
	for (const name of [
		"src",
		"scripts",
		"package.json",
		"bunfig.toml",
		"tsconfig.json",
		".bun-version",
		"client",
	]) {
		if (existsSync(join(root, name)))
			cpSync(join(root, name), join(dir, name), { recursive: true });
	}
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	git(dir, "init", "-q", "-b", "main");
	const real = realpathSync(dir);
	return {
		dir: real,
		entry: join(real, "src/cli/werk.ts"),
		plugin: join(real, "scripts/verbs-plugin.ts"),
	};
}
export const tokenOf = (html: string) =>
	html.match(/<meta name="werk-token" content="([^"]*)"/)?.[1] ?? "";
export async function getJson(url: string): Promise<any> {
	return JSON.parse(await (await fetch(url)).text());
}
/** An empty git repository folder. */
export function repoDir(parent: string, name: string): string {
	const d = join(parent, name);
	mkdirSync(d, { recursive: true });
	git(d, "init", "-q", "-b", "main");
	return realpathSync(d);
}

import { appendFileSync } from "node:fs";
import { dirname } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";

/** Writes board events straight into the project's board log. */
export function seedBoard(p: Project, events: object[]): void {
	const path = boardLogPath(p.mapLog, p.env);
	mkdirSync(dirname(path), { recursive: true });
	appendFileSync(path, events.map((e) => `${JSON.stringify(e)}\n`).join(""));
}
export const planned = (id: string) => ({ type: "planned", id, title: `Title ${id}`, blockers: [], column: "ready" });
/** A git repository with a main branch and one commit. */
export function targetRepo(): string {
	const d = repoDir(tmp(), "target-repo");
	writeFileSync(join(d, "f.txt"), "x\n");
	git(d, "config", "user.email", "t@example.com");
	git(d, "config", "user.name", "t");
	git(d, "add", ".");
	git(d, "commit", "-q", "-m", "first");
	return d;
}
