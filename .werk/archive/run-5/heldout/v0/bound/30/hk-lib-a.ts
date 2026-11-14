// Helpers of the hk tests for steps 15.5, 35.x and 39.5. Every test copies $WERK_BASE and starts this checkout's own command line.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
	appendFileSync,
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
import { delimiter, join, resolve } from "node:path";

export const ROOT = resolve(import.meta.dir, "..");
const ENTRY = join(ROOT, "src/cli/werk.ts");
const PLUGIN = join(ROOT, "scripts/verbs-plugin.ts");
const FAKE_BIN = join(ROOT, "tests/fake-agent/bin");
export const tmp = (prefix = "hk-") =>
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
			v === undefined ||
			k.startsWith("WERK_") ||
			k.startsWith("GIT_") ||
			k === "BUN_OPTIONS"
		)
			continue;
		env[k] = v;
	}
	return { ...env, ...extra };
}
export function git(cwd: string, ...args: string[]): string {
	return (
		spawnSync("git", args, { cwd, env: cleanEnv(), encoding: "utf8" }).stdout ??
		""
	).trim();
}
export function repo(parent: string, name: string): string {
	const dir = join(parent, name);
	mkdirSync(dir, { recursive: true });
	git(dir, "init", "-q", "-b", "main");
	git(dir, "config", "user.email", "t@example.com");
	git(dir, "config", "user.name", "t");
	writeFileSync(join(dir, "f.txt"), "x\n");
	git(dir, "add", ".");
	git(dir, "commit", "-q", "-m", "first");
	return realpathSync(dir);
}
export function copyBase(): { parent: string; dir: string; home: string } {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(base)) {
		console.error("FAIL: WERK_BASE is not set to the base project");
		process.exit(1);
	}
	const parent = tmp();
	const dir = join(parent, "proj");
	cpSync(base, dir, { recursive: true });
	git(dir, "config", "user.email", "t@example.com");
	git(dir, "config", "user.name", "t");
	return { parent, dir: realpathSync(dir), home: tmp("hk-home-") };
}
export type Run = { code: number; out: string; err: string; all: string };
export function werkIn(
	cwd: string,
	env: Record<string, string>,
	...args: string[]
): Run {
	return werkWith(ENTRY, cwd, env, ...args);
}
export function werkWith(
	entry: string,
	cwd: string,
	env: Record<string, string>,
	...args: string[]
): Run {
	const r = spawnSync("bun", ["--preload", PLUGIN, entry, ...args], {
		cwd,
		env: cleanEnv({ WERK_OPEN: "true", ...env }),
		encoding: "utf8",
		timeout: 90_000,
	});
	const out = r.stdout ?? "";
	const err = r.stderr ?? "";
	return { code: r.status ?? -1, out, err, all: out + err };
}

export const TICKET = "v0/01";
export type Planned = {
	dir: string;
	env: Record<string, string>;
	werk(...a: string[]): Run;
};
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
/** A copy of the base project with a planned ticket on the board (one check), no target yet when `target` is false. */
export function planned(
	opts: { check?: string; target?: boolean; ignore?: string } = {},
): Planned {
	const { parent, dir, home } = copyBase();
	const scriptPath = join(parent, "fake-agent-script.json");
	const roles = ["builder", "pass", "session", "grader", "reviewer", "chat"];
	writeFileSync(
		scriptPath,
		JSON.stringify({
			roles: Object.fromEntries(
				roles.map((r) => [r, { replies: Array(6).fill(done) }]),
			),
		}),
	);
	const env: Record<string, string> = {
		HOME: home,
		PATH: [FAKE_BIN, ...(process.env.PATH ?? "").split(delimiter)].join(
			delimiter,
		),
		WERK_USER_DIR: join(parent, "user"),
		WERK_FAKE_SCRIPT: scriptPath,
	};
	const boardLog = join(env.WERK_USER_DIR as string, "boards");
	mkdirSync(boardLog, { recursive: true });
	const p: Planned = { dir, env, werk: (...a) => werkIn(dir, env, ...a) };
	// The board log lives where `werk events` etc. expect; ask the product by setting a target when needed.
	const plannedEvent = {
		type: "planned",
		id: TICKET,
		title: "A ticket",
		blockers: [],
		column: "ready",
	};
	mkdirSync(join(dir, ".werk", "tickets"), { recursive: true });
	writeFileSync(
		join(dir, ".werk", "tickets", "01-a-ticket.md"),
		`title: A ticket\ncites: what\nblocked_by:\nstories: 1\ntouches: f.txt\n\n## What to build\nA file.\n\n## Acceptance criteria\n1. The file exists.\n\n## Checks\n- \`${opts.check ?? "true"}\`\n`,
	);
	if (opts.ignore !== undefined)
		writeFileSync(join(dir, ".gitignore"), opts.ignore);
	seedBoard(p, plannedEvent);
	if (opts.target !== false) {
		const t = p.werk("target", repo(tmp(), "target-repo"));
		need(t.code === 0, `werk target sets a target: ${t.all}`);
	}
	return p;
}
export async function seedBoardAsync() {}
export function seedBoard(p: Planned, ...events: object[]): void {
	// Resolve the board log path the way the product does.
	const code = `import { boardLogPath } from ${JSON.stringify(join(ROOT, "src/board/log-file.ts"))}; console.log(boardLogPath(process.argv[1], process.env));`;
	const r = spawnSync("bun", ["-e", code, join(p.dir, ".werk", "log.jsonl")], {
		env: cleanEnv(p.env),
		encoding: "utf8",
	});
	const log = r.stdout.trim();
	mkdirSync(join(log, ".."), { recursive: true });
	for (const e of events) appendFileSync(log, `${JSON.stringify(e)}\n`);
}
export const pipeLog = (p: Planned) => join(p.dir, ".werk", "pipeline.jsonl");
export const events = (p: Planned): Record<string, any>[] =>
	existsSync(pipeLog(p))
		? readFileSync(pipeLog(p), "utf8")
				.split("\n")
				.filter(Boolean)
				.map((l) => JSON.parse(l))
		: [];
export const status = (p: Planned) =>
	git(p.dir, "status", "--porcelain", "--untracked-files=all");
/** The person starts a build of the ticket. Fails the test at once when the command line has no build operation. */
export function build(p: Planned, must = true): Run {
	const r = p.werk("build", TICKET);
	if (must)
		need(
			!/unknown verb|unknown command|Usage: werk/i.test(r.all),
			`werk has no build operation: ${r.all.split("\n")[0]}`,
		);
	return r;
}

// ---- server (15.5) ----
export async function serveIn(
	entry: string,
	cwd: string,
	env: Record<string, string>,
) {
	const proc: ChildProcess = spawn(
		"bun",
		[
			...(entry === ENTRY ? ["--preload", PLUGIN] : []),
			entry,
			"serve",
			"--port",
			"0",
		],
		{ cwd, env: cleanEnv(env), stdio: ["ignore", "pipe", "pipe"] },
	);
	let output = "";
	proc.stdout?.on("data", (c) => {
		output += c;
	});
	proc.stderr?.on("data", (c) => {
		output += c;
	});
	const t0 = Date.now();
	let port = 0;
	while (Date.now() - t0 < 30000) {
		const m = output.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) {
			port = Number(m[1]);
			break;
		}
		if (proc.exitCode !== null) break;
		await Bun.sleep(50);
	}
	const stop = async () => {
		const kids = spawnSync("pgrep", ["-P", String(proc.pid)], {
			encoding: "utf8",
		})
			.stdout.split("\n")
			.filter(Boolean);
		if (proc.exitCode === null) proc.kill("SIGTERM");
		await Promise.race([
			new Promise((r) => proc.once("exit", r)),
			Bun.sleep(4000),
		]);
		for (const k of kids)
			try {
				process.kill(Number(k), "SIGKILL");
			} catch {}
		try {
			proc.kill("SIGKILL");
		} catch {}
	};
	if (!port) {
		await stop();
		throw new Error(`werk serve did not start: ${output}`);
	}
	return { url: `http://127.0.0.1:${port}`, output: () => output, stop };
}
export function checkoutCopy(): { dir: string; entry: string } {
	const dir = tmp("hk-checkout-");
	for (const n of [
		"src",
		"scripts",
		"package.json",
		"bunfig.toml",
		"tsconfig.json",
		".bun-version",
		"client",
		"Makefile",
		"vite.config.ts",
		"biome.json",
		"playwright.config.ts",
	]) {
		if (existsSync(join(ROOT, n)))
			cpSync(join(ROOT, n), join(dir, n), { recursive: true });
	}
	symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
	git(dir, "init", "-q", "-b", "main");
	return { dir, entry: join(dir, "src/cli/werk.ts") };
}
