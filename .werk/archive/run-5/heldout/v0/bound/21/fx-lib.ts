// Helpers of the fx-* tests: a copy of the base project, this checkout's own command line, and a server.
import {
	type ChildProcess,
	execFileSync,
	spawn,
	spawnSync,
} from "node:child_process";
import {
	appendFileSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	realpathSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dirname ?? __dirname, "..");
export const entry = join(root, "src/cli/werk.ts");
export const plugin = join(root, "scripts/verbs-plugin.ts");

export const tmp = (prefix = "werk-fx-"): string =>
	realpathSync(mkdtempSync(join(tmpdir(), prefix)));

export function cleanEnv(
	extra: Record<string, string> = {},
): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (
			v !== undefined &&
			!k.startsWith("WERK_") &&
			!k.startsWith("GIT_") &&
			k !== "BUN_OPTIONS"
		)
			env[k] = v;
	}
	return { ...env, ...extra };
}

/** A copy of the base project (a git repository with the map), in a new folder. */
export function copyBase(): string {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(base))
		throw new Error("WERK_BASE names no base project");
	const dir = join(tmp(), "proj");
	cpSync(base, dir, { recursive: true });
	return dir;
}

export type Result = { code: number; out: string };

export type Proj = {
	dir: string;
	home: string;
	werk(...args: string[]): Result;
	/** Adds a card as a ghost. */
	add(id: string, flags?: string[]): void;
	accept(id: string): void;
	real(id: string, flags?: string[]): void;
	seedBoard(...events: object[]): string;
};

export function proj(): Proj {
	const dir = copyBase();
	const home = tmp("werk-home-");
	const werk = (...args: string[]): Result => {
		const r = spawnSync("bun", ["--preload", plugin, entry, ...args], {
			cwd: dir,
			env: cleanEnv({ WERK_USER_DIR: home }),
			encoding: "utf8",
			timeout: 60000,
		});
		return { code: r.status ?? -1, out: `${r.stdout}${r.stderr}` };
	};
	const must = (r: Result, what: string) => {
		if (r.code !== 0) throw new Error(`${what}: ${r.out}`);
	};
	const p: Proj = {
		dir,
		home,
		werk,
		add: (id, flags = []) => must(werk("add", id, ...(flags.includes("--title") ? [] : ["--title", `Title of ${id}`]), ...flags), `add ${id}`),
		accept: (id) => must(werk("accept", id, "--actor", "you"), `accept ${id}`),
		real(id, flags = []) {
			p.add(id, flags);
			p.accept(id);
		},
		seedBoard(...events) {
			const log = boardLog(dir, home);
			mkdirSync(join(home, "boards"), { recursive: true });
			for (const e of events) appendFileSync(log, `${JSON.stringify(e)}\n`);
			return log;
		},
	};
	return p;
}

/** The board log path, as the product computes it. */
function boardLog(dir: string, home: string): string {
	const code = `import { boardLogPath } from ${JSON.stringify(join(root, "src/board/log-file.ts"))}; console.log(boardLogPath(process.argv[1], { WERK_USER_DIR: ${JSON.stringify(home)} }));`;
	const r = spawnSync("bun", ["-e", code, join(dir, ".werk", "log.jsonl")], {
		env: cleanEnv(),
		encoding: "utf8",
	});
	return r.stdout.trim();
}

export type Serve = {
	url: string;
	port: number;
	output(): string;
	stop(): Promise<void>;
};

/** Starts `werk serve --port 0` in a folder and waits for the line that names the port. */
export async function serve(
	cwd: string,
	env: Record<string, string>,
	entryFile = entry,
): Promise<Serve> {
	const proc: ChildProcess = spawn("bun", [entryFile, "serve", "--port", "0"], {
		cwd,
		// A checkout copy has its own bunfig preload.
		env: cleanEnv({
			...(entryFile === entry ? { BUN_OPTIONS: `--preload ${plugin}` } : {}),
			WERK_OPEN: "true",
			...env,
		}),
		stdio: ["ignore", "pipe", "pipe"],
	});
	let out = "";
	proc.stdout?.on("data", (c) => {
		out += c;
	});
	proc.stderr?.on("data", (c) => {
		out += c;
	});
	let port = 0;
	for (let i = 0; i < 600 && !port; i++) {
		const m = out.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) port = Number(m[1]);
		else if (proc.exitCode !== null) break;
		else await new Promise((r) => setTimeout(r, 50));
	}
	const stop = async () => {
		if (proc.pid === undefined) return;
		const kids = spawnSync("pgrep", ["-P", String(proc.pid)], {
			encoding: "utf8",
		})
			.stdout.split("\n")
			.filter(Boolean);
		const exited = new Promise<void>((r) => proc.once("exit", () => r()));
		if (proc.exitCode === null) proc.kill("SIGTERM");
		await Promise.race([exited, new Promise((r) => setTimeout(r, 4000))]);
		for (const k of kids) {
			try {
				process.kill(Number(k), "SIGKILL");
			} catch {}
		}
		try {
			proc.kill("SIGKILL");
		} catch {}
	};
	if (!port) {
		await stop();
		throw new Error(`werk serve did not start: ${out}`);
	}
	return { url: `http://127.0.0.1:${port}`, port, output: () => out, stop };
}

export const tokenOf = (html: string): string =>
	html.match(/<meta name="werk-token" content="([^"]*)"/)?.[1] ?? "";

/** A git repository with a main branch and one commit. */
export function gitRepo(parent: string, name: string): string {
	const dir = join(parent, name);
	mkdirSync(dir, { recursive: true });
	const g = (...a: string[]) =>
		execFileSync("git", a, { cwd: dir, env: cleanEnv(), encoding: "utf8" });
	g("init", "-q", "-b", "main");
	g("config", "user.email", "t@example.com");
	g("config", "user.name", "t");
	writeFileSync(join(dir, "f.txt"), "x\n");
	g("add", ".");
	g("commit", "-q", "-m", "first");
	return realpathSync(dir);
}

/** A copy of this checkout's source that stands in for "the werk checkout". */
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
		"vite.config.ts",
		"biome.json",
	]) {
		if (existsSync(join(root, name)))
			cpSync(join(root, name), join(dir, name), { recursive: true });
	}
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	execFileSync("git", ["init", "-q", "-b", "main"], {
		cwd: dir,
		env: cleanEnv(),
	});
	return { dir, entry: join(dir, "src/cli/werk.ts") };
}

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

export type Site = { p: Proj; url: string; name: string; page(id?: string): string; stop(): Promise<void> };

/** A copy of the base project with a running server, for a browser test. The client is built in a copy of this checkout, so the checkout itself is not written. */
export async function site(): Promise<{ p: Proj; start(): Promise<Site> }> {
	const p = proj();
	return {
		p,
		async start() {
			const co = checkoutCopy();
			const built = spawnSync("bun", ["scripts/build-client.ts"], { cwd: co.dir, env: cleanEnv(), encoding: "utf8" });
			if (built.status !== 0) throw new Error(`client build failed: ${built.stdout}${built.stderr}`);
			const s = await serve(p.dir, { WERK_USER_DIR: p.home }, co.entry);
			const name = p.dir.split("/").pop() as string;
			const base = `${s.url}/p/${encodeURIComponent(name)}/map`;
			return { p, url: s.url, name, page: (id) => (id === undefined ? base : `${base}/${encodeURIComponent(id)}`), stop: s.stop };
		},
	};
}
