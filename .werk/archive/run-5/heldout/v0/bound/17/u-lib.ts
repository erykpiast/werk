// Helpers of the u- tests. Node APIs only, so the same file runs under Bun and under the browser runner.
// Every test copies the base project from $WERK_BASE, copies this checkout's source into a folder of its own
// (so the client build and dev mode never write into the checkout) and starts that copy's command line.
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
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const root = resolve(import.meta.dirname, "..");
export const tmp = (prefix = "werk-u-") =>
	realpathSync(mkdtempSync(join(tmpdir(), prefix)));

const failures: string[] = [];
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
export function need(ok: unknown, msg: string): void {
	if (!ok) {
		throw new Error(`FAIL: ${msg}`);
	}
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
	const r = spawnSync(
		"git",
		[
			"-c",
			"user.email=t@example.com",
			"-c",
			"user.name=t",
			"-c",
			"commit.gpgsign=false",
			...args,
		],
		{
			cwd,
			env: cleanEnv(),
			encoding: "utf8",
		},
	);
	return `${r.stdout ?? ""}`.trim();
}

/** A git repository with a main branch and one commit. */
export function repo(parent: string, name: string): string {
	const dir = join(parent, name);
	mkdirSync(dir, { recursive: true });
	git(dir, "init", "-q", "-b", "main");
	writeFileSync(join(dir, "f.txt"), "x\n");
	git(dir, "add", ".");
	git(dir, "commit", "-q", "-m", "first");
	return realpathSync(dir);
}

const COPIED = [
	"src",
	"scripts",
	"package.json",
	"bunfig.toml",
	"tsconfig.json",
	"client",
	"vite.config.ts",
	".bun-version",
	"biome.json",
];

export type App = { dir: string; entry: string; plugin: string };

/** A copy of this checkout's source, a git repository; `build` also builds the client into the copy. */
export function appCopy(build = false): App {
	const dir = tmp("werk-uapp-");
	for (const n of COPIED)
		if (existsSync(join(root, n)))
			cpSync(join(root, n), join(dir, n), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	git(dir, "init", "-q", "-b", "main");
	if (build) {
		const r = spawnSync("bun", ["scripts/build-client.ts"], {
			cwd: dir,
			env: cleanEnv(),
			encoding: "utf8",
		});
		if (r.status !== 0)
			throw new Error(`the client build failed: ${r.stdout}${r.stderr}`);
	}
	return {
		dir,
		entry: join(dir, "src/cli/werk.ts"),
		plugin: join(dir, "scripts/verbs-plugin.ts"),
	};
}

export type Result = { code: number; out: string; err: string; all: string };

export function werkIn(
	app: App,
	cwd: string,
	env: Record<string, string>,
	...args: string[]
): Result {
	const r = spawnSync("bun", ["--preload", app.plugin, app.entry, ...args], {
		cwd,
		env: cleanEnv(env),
		encoding: "utf8",
		timeout: 120000,
	});
	const out = r.stdout ?? "";
	const err = r.stderr ?? "";
	return { code: r.status ?? -1, out, err, all: out + err };
}

/** A copy of the base project in a folder of the given name. */
export function copyBase(parent: string, name: string): string {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(join(base, ".git"))) {
		console.error("FAIL: WERK_BASE is not set to a base project");
		process.exit(1);
	}
	const dir = join(parent, name);
	mkdirSync(dir, { recursive: true });
	cpSync(base, dir, { recursive: true });
	return realpathSync(dir);
}

function killTree(proc: ChildProcess) {
	if (proc.pid === undefined) return;
	const kids = spawnSync("pgrep", ["-P", String(proc.pid)], {
		encoding: "utf8",
	})
		.stdout.split("\n")
		.filter(Boolean);
	try {
		proc.kill("SIGTERM");
	} catch {}
	for (const k of kids) {
		try {
			process.kill(Number(k), "SIGKILL");
		} catch {}
	}
}

export type Site = {
	app: App;
	home: string;
	dirs: Record<string, string>;
	/** The address of the server; the port stays the same over a restart. */
	url: string;
	werk(project: string, ...args: string[]): Result;
	/** Adds a card as a ghost, and accepts it unless `ghost`. */
	card(
		project: string,
		id: string,
		opts?: {
			title?: string;
			body?: string;
			parent?: string;
			why?: string;
			ghost?: boolean;
		},
	): void;
	stop(): Promise<void>;
	start(): Promise<void>;
	output(): string;
	cleanup(): void;
};

/** The base project copied once per name, the first one served; the others join the running server. */
export async function site(
	names: string[],
	opts: { build?: boolean; dev?: boolean; app?: App } = {},
): Promise<Site> {
	const app = opts.app ?? appCopy(opts.build ?? true);
	const parent = tmp("werk-usite-");
	const home = tmp("werk-uhome-");
	const dirs: Record<string, string> = {};
	for (const n of names) dirs[n] = copyBase(parent, n);
	const env = (extra: Record<string, string> = {}) => ({
		WERK_USER_DIR: home,
		WERK_OPEN: "true",
		BUN_OPTIONS: `--preload ${app.plugin}`,
		...(opts.dev ? { WERK_DEV: "1" } : {}),
		...extra,
	});
	const werk = (project: string, ...args: string[]) =>
		werkIn(app, dirs[project] as string, { WERK_USER_DIR: home }, ...args);
	const procs: ChildProcess[] = [];
	let output = "";
	let port = 0;
	const begin = (name: string, wantPort: number) => {
		const proc = spawn(
			"bun",
			[app.entry, "serve", "--port", String(wantPort)],
			{
				cwd: dirs[name],
				env: cleanEnv(env()),
				stdio: ["ignore", "pipe", "pipe"],
			},
		);
		procs.push(proc);
		let mine = "";
		const on = (c: Buffer) => {
			mine += c;
			output += c;
		};
		proc.stdout?.on("data", on);
		proc.stderr?.on("data", on);
		return { proc, mine: () => mine };
	};
	const until = async (f: () => boolean, ms: number) => {
		const end = Date.now() + ms;
		while (Date.now() < end && !f())
			await new Promise((r) => setTimeout(r, 50));
		return f();
	};
	const start = async () => {
		const first = begin(names[0] as string, port);
		const found = () =>
			/serves on http:\/\/127\.0\.0\.1:(\d+)/.test(first.mine());
		if (!(await until(found, 30000)))
			throw new Error(`werk serve did not start: ${first.mine()}`);
		port = Number(
			first.mine().match(/serves on http:\/\/127\.0\.0\.1:(\d+)/)?.[1],
		);
		for (const n of names.slice(1)) {
			const other = begin(n, 0);
			if (
				!(await until(() => /added|refused|error/i.test(other.mine()), 15000))
			)
				throw new Error(`adding ${n}: ${other.mine()}`);
		}
	};
	const stop = async () => {
		for (const p of procs.splice(0)) {
			const done = new Promise<void>((r) => p.once("exit", () => r()));
			killTree(p);
			await Promise.race([done, new Promise((r) => setTimeout(r, 4000))]);
		}
		await new Promise((r) => setTimeout(r, 300));
	};
	const s: Site = {
		app,
		home,
		dirs,
		get url() {
			return `http://127.0.0.1:${port}`;
		},
		werk,
		card(project, id, o = {}) {
			const a = werk(
				project,
				"add",
				id,
				"--title",
				o.title ?? `Title of ${id}`,
				...(o.why ? ["--why", o.why] : []),
				...(o.body ? ["--body", o.body] : []),
				...(o.parent ? ["--parent", o.parent] : []),
			);
			need(a.code === 0, `add ${id}: ${a.all}`);
			if (o.ghost) return;
			const b = werk(project, "accept", id, "--actor", "you");
			need(b.code === 0, `accept ${id}: ${b.all}`);
		},
		stop,
		start,
		output: () => output,
		cleanup() {
			for (const p of procs.splice(0)) killTree(p);
			for (const d of [parent, home, opts.app ? "" : app.dir])
				if (d) rmSync(d, { recursive: true, force: true });
		},
	};
	await start();
	return s;
}

export {
	appendFileSync,
	dirname,
	existsSync,
	join,
	mkdirSync,
	readFileSync,
	writeFileSync,
};
