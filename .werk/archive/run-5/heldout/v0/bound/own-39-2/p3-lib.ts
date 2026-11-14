// Helpers of the p3 tests. Node modules only, so a Playwright test and a Bun script can both load this file.
// Every test copies the base project in $WERK_BASE into its own folder and starts this checkout's own command line.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
	appendFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { boardLogPath } from "../src/board/log-file.ts";
import { ticketsDirOf } from "../src/board/session.ts";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ENTRY = join(ROOT, "src/cli/werk.ts");
const FAKE_BIN = join(ROOT, "tests/fake-agent/bin");
const REMOVED = ["WERK_", "CLAUDE", "ANTHROPIC_", "GIT_", "BUN_OPTIONS"];

export const tmp = (prefix = "p3-") =>
	realpathSync(mkdtempSync(join(tmpdir(), prefix)));

export function cleanEnv(
	extra: Record<string, string> = {},
): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v === undefined || REMOVED.some((p) => k.startsWith(p))) continue;
		env[k] = v;
	}
	return { ...env, ...extra };
}

export function git(cwd: string, ...args: string[]): string {
	const r = spawnSync("git", args, { cwd, env: cleanEnv(), encoding: "utf8" });
	return `${r.stdout ?? ""}`.trim();
}

/** A new folder with a git repository, for a scratch project that the base does not cover. */
export function repo(parent: string, name: string, commit = true): string {
	const dir = join(parent, name);
	mkdirSync(dir, { recursive: true });
	git(dir, "init", "-q", "-b", "main");
	git(dir, "config", "user.email", "t@example.com");
	git(dir, "config", "user.name", "t");
	if (commit) {
		writeFileSync(join(dir, "f.txt"), "x\n");
		git(dir, "add", ".");
		git(dir, "commit", "-q", "-m", "first");
	}
	return realpathSync(dir);
}

/** A copy of the base project, in its own folder. The folder is named "proj". */
export function copyBase(name = "proj"): {
	parent: string;
	dir: string;
	home: string;
} {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(base))
		throw new Error("WERK_BASE is not set to the base project");
	const parent = tmp();
	const dir = join(parent, name);
	cpSync(base, dir, { recursive: true });
	git(dir, "config", "user.email", "t@example.com");
	git(dir, "config", "user.name", "t");
	return { parent, dir: realpathSync(dir), home: tmp("p3-home-") };
}

export type Run = { code: number; out: string; err: string };

export function werkIn(
	cwd: string,
	env: Record<string, string>,
	...args: string[]
): Run {
	const r = spawnSync("bun", [ENTRY, ...args], {
		cwd,
		env: cleanEnv({ ...env, WERK_OPEN: "true" }),
		encoding: "utf8",
		timeout: 90_000,
	});
	return { code: r.status ?? -1, out: r.stdout ?? "", err: r.stderr ?? "" };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function freePort(): Promise<number> {
	return new Promise((res, rej) => {
		const probe = createServer();
		probe.once("error", rej);
		probe.listen(0, "127.0.0.1", () => {
			const { port } = probe.address() as { port: number };
			probe.close(() => res(port));
		});
	});
}

export type Script = {
	roles: Record<string, { replies: unknown[][]; exit?: number }>;
};

export type Booted = {
	url: string;
	name: string;
	dir: string;
	home: string;
	userDir: string;
	scriptPath?: string;
	env: Record<string, string>;
	/** Runs the command line in the project folder; fails the test on a non-zero exit. */
	werk(...args: string[]): Run;
	/** Appends events to the project's board log, as the loops would. */
	board(...events: object[]): void;
	ticketFile(subtree: string, name: string, text: string): void;
	sessionLog(name: string, text: string): string;
	stop(): Promise<void>;
	start(): Promise<void>;
	output(): string;
	remove(): void;
};

/** Copies the base project, starts `werk serve` in the copy with the fake agent first on the search list. */
export async function boot(
	options: {
		entry?: string;
		script?: Script;
		dev?: boolean;
		setup?: (p: {
			dir: string;
			werk: (...a: string[]) => Run;
			env: Record<string, string>;
		}) => void;
	} = {},
): Promise<Booted> {
	const { parent, dir, home } = copyBase();
	const userDir = join(parent, "user");
	const env: Record<string, string> = {
		HOME: home,
		PATH: [FAKE_BIN, ...(process.env.PATH ?? "").split(delimiter)].join(
			delimiter,
		),
		WERK_USER_DIR: userDir,
		WERK_OPEN: "true",
	};
	let scriptPath: string | undefined;
	if (options.script) {
		scriptPath = join(parent, "fake-agent-script.json");
		writeFileSync(scriptPath, JSON.stringify(options.script));
		env.WERK_FAKE_SCRIPT = scriptPath;
	}
	if (options.dev) env.WERK_DEV = "1";
	const werk = (...args: string[]) => {
		const r = werkIn(dir, env, ...args);
		if (r.code !== 0)
			throw new Error(
				`werk ${args.join(" ")} failed (${r.code}): ${r.err}${r.out}`,
			);
		return r;
	};
	options.setup?.({ dir, werk, env });
	const port = await freePort();
	let child: ChildProcess | undefined;
	let output = "";
	const start = () =>
		new Promise<void>((res, rej) => {
			child = spawn(
				"bun",
				[options.entry ?? ENTRY, "serve", "--port", String(port)],
				{
					cwd: dir,
					env: cleanEnv(env),
					stdio: ["ignore", "pipe", "pipe"],
				},
			);
			const onData = (c: Buffer) => {
				output += c.toString();
				if (output.includes(`serves on http://127.0.0.1:${port}`)) res();
			};
			child.stdout?.on("data", onData);
			child.stderr?.on("data", onData);
			child.once("exit", () =>
				rej(new Error(`werk serve ended early:\n${output}`)),
			);
		});
	const stop = async () => {
		const running = child;
		child = undefined;
		if (!running || running.exitCode !== null) return;
		running.removeAllListeners("exit");
		const ended = new Promise((r) => running.once("exit", r));
		running.kill("SIGTERM");
		await Promise.race([ended, sleep(5000)]);
		try {
			running.kill("SIGKILL");
		} catch {}
	};
	const logFile = () =>
		boardLogPath(join(dir, ".werk", "log.jsonl"), { WERK_USER_DIR: userDir });
	await start();
	return {
		url: `http://127.0.0.1:${port}`,
		name: "proj",
		dir,
		home,
		userDir,
		...(scriptPath ? { scriptPath } : {}),
		env,
		werk,
		board(...events) {
			const path = logFile();
			mkdirSync(dirname(path), { recursive: true });
			appendFileSync(
				path,
				events.map((e) => `${JSON.stringify(e)}\n`).join(""),
			);
		},
		ticketFile(subtree, name, text) {
			const folder = join(ticketsDirOf(logFile()), subtree);
			mkdirSync(folder, { recursive: true });
			writeFileSync(join(folder, name), text);
		},
		sessionLog(name, text) {
			const path = join(userDir, "boards", name);
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, text);
			return name;
		},
		stop,
		start,
		output: () => output,
		remove() {
			rmSync(parent, { recursive: true, force: true });
		},
	};
}

/** The server's token, read from the page the way the page does. */
export async function tokenOf(url: string, name: string): Promise<string> {
	const html = await (await fetch(`${url}/p/${name}/map`)).text();
	return html.match(/<meta name="werk-token" content="([^"]*)"/)?.[1] ?? "";
}

/** A copy of this checkout's source that stands in for "the werk checkout", so a dev start writes nothing in the real one. */
export function checkoutCopy(): { dir: string; entry: string } {
	const dir = join(tmp("p3-checkout-"), "werkcopy");
	mkdirSync(dir);
	for (const name of [
		"src",
		"scripts",
		"package.json",
		"bunfig.toml",
		"tsconfig.json",
		".bun-version",
		"client",
		"vite.config.ts",
	]) {
		if (existsSync(join(ROOT, name)))
			cpSync(join(ROOT, name), join(dir, name), { recursive: true });
	}
	symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
	git(dir, "init", "-q", "-b", "main");
	return { dir: realpathSync(dir), entry: join(dir, "src/cli/werk.ts") };
}

export function readJsonl(path: string): Record<string, unknown>[] {
	return existsSync(path)
		? readFileSync(path, "utf8")
				.split("\n")
				.filter(Boolean)
				.map((l) => JSON.parse(l))
		: [];
}

/** A ticket file with the header lines and sections that the board reads. */
export function ticketText(
	over: Partial<{
		title: string;
		cites: string;
		blocked_by: string;
		build: string;
		criteria: string;
		checks: string;
	}> = {},
): string {
	const v = {
		title: "A ticket",
		cites: "",
		blocked_by: "",
		build: "Build a thing.",
		criteria: "- [ ] The thing exists.",
		checks: "- `make test`",
		...over,
	};
	return `title: ${v.title}
cites: ${v.cites}
blocked_by: ${v.blocked_by}
stories: 1
touches: f.txt

## What to build

${v.build}

## Acceptance criteria

${v.criteria}

## Checks

${v.checks}
`;
}

// ---- checks for a Bun script test ----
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
