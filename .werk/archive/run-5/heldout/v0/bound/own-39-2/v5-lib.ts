// Helpers of the v5 held-out tests. Node modules only, so a browser test and a plain bun script can both load them.
// Each test copies the base project from $WERK_BASE, and starts this checkout's own command line.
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
import { dirname, join, resolve } from "node:path";
import { boardLogPath } from "../src/board/log-file.ts";
import { ticketsDirOf } from "../src/board/session.ts";

export const ROOT = resolve(import.meta.dirname ?? __dirname, "..");
export const ENTRY = join(ROOT, "src/cli/werk.ts");
export const PLUGIN = join(ROOT, "scripts/verbs-plugin.ts");

export const real = (p: string) => realpathSync(p);
export const tmp = (prefix = "werk-v5-") =>
	real(mkdtempSync(join(tmpdir(), prefix)));

/** The environment of a child: the person's variables, without any werk or git variable of the outer run. */
export function cleanEnv(
	extra: Record<string, string> = {},
): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (
			v !== undefined &&
			!k.startsWith("WERK_") &&
			!k.startsWith("GIT_") &&
			k !== "BUN_OPTIONS"
		)
			out[k] = v;
	}
	return { ...out, ...extra };
}

export function git(cwd: string, ...args: string[]): string {
	const r = spawnSync("git", args, { cwd, env: cleanEnv(), encoding: "utf8" });
	if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
	return r.stdout.trim();
}

/** A git repository with a main branch and one commit. */
export function repo(parent: string, name: string): string {
	const dir = join(parent, name);
	mkdirSync(dir, { recursive: true });
	git(dir, "init", "-q", "-b", "main");
	git(dir, "config", "user.email", "t@example.com");
	git(dir, "config", "user.name", "t");
	writeFileSync(join(dir, "f.txt"), "x\n");
	git(dir, "add", ".");
	git(dir, "commit", "-q", "-m", "first");
	return real(dir);
}

export type Project = {
	dir: string;
	home: string;
	name: string;
	mapLog: string;
	env: Record<string, string>;
	werk(...args: string[]): { code: number; out: string };
	/** Runs the command line and stops the test when it fails. */
	must(...args: string[]): string;
	/** Appends events to the project's board log, as the loops would. */
	board(...events: object[]): void;
	/** Writes the file of a ticket, in the folder of its subtree. */
	ticketFile(subtree: string, name: string, text: string): void;
	/** Writes a file beside the board log, where a relative session log is read from. */
	sessionLog(name: string, text: string): string;
};

/** A copy of the base project in its own folder. The base is never changed. */
export function project(): Project {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(join(base, ".git")))
		throw new Error("WERK_BASE is not set to a base project");
	const parent = tmp("werk-v5p-");
	const dir = join(parent, "proj");
	cpSync(base, dir, { recursive: true });
	const home = tmp("werk-v5h-");
	const mapLog = join(dir, ".werk", "log.jsonl");
	const env = { WERK_USER_DIR: home, WERK_OPEN: "true" };
	const boardPath = () => boardLogPath(mapLog, { WERK_USER_DIR: home });
	const werk = (...args: string[]) => {
		const r = spawnSync("bun", ["--preload", PLUGIN, ENTRY, ...args], {
			cwd: dir,
			env: cleanEnv(env),
			encoding: "utf8",
			timeout: 120000,
		});
		return { code: r.status ?? -1, out: `${r.stdout}${r.stderr}` };
	};
	return {
		dir,
		home,
		name: "proj",
		mapLog,
		env,
		werk,
		must(...args) {
			const r = werk(...args);
			if (r.code !== 0)
				throw new Error(`werk ${args.join(" ")} failed: ${r.out}`);
			return r.out;
		},
		board(...events) {
			mkdirSync(dirname(boardPath()), { recursive: true });
			appendFileSync(
				boardPath(),
				events.map((e) => `${JSON.stringify(e)}\n`).join(""),
			);
		},
		ticketFile(subtree, name, text) {
			const folder = join(ticketsDirOf(boardPath()), subtree);
			mkdirSync(folder, { recursive: true });
			writeFileSync(join(folder, name), text);
		},
		sessionLog(name, text) {
			const path = join(dirname(boardPath()), name);
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, text);
			return name;
		},
	};
}

export type Card = {
	id: string;
	title?: string;
	body?: string;
	parent?: string;
	kind?: string;
	ghost?: boolean;
};

/** Adds cards with the command line; a card is real (accepted by the person) unless `ghost`. */
export function addCards(p: Project, cards: Card[]): void {
	for (const c of cards) {
		p.must(
			"add",
			c.id,
			"--title",
			c.title ?? `Title of ${c.id}`,
			...(c.kind ? ["--kind", c.kind] : []),
			...(c.body ? ["--body", c.body] : []),
			...(c.parent ? ["--parent", c.parent] : []),
		);
		if (!c.ghost) p.must("accept", c.id, "--actor", "you");
	}
}

export type App = { dir: string; entry: string; plugin: string };

const COPIED = ["src", "client", "scripts", "package.json", "bunfig.toml", "tsconfig.json", "vite.config.ts", ".bun-version"];

/** A copy of this checkout's source in its own folder, with the client built there: nothing is written into the checkout. */
export function appCopy(build = true): App {
	const dir = tmp("werk-v5a-");
	for (const n of COPIED) if (existsSync(join(ROOT, n))) cpSync(join(ROOT, n), join(dir, n), { recursive: true });
	symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
	git(dir, "init", "-q", "-b", "main");
	if (build) {
		const r = spawnSync("bun", ["scripts/build-client.ts"], { cwd: dir, env: cleanEnv(), encoding: "utf8" });
		if (r.status !== 0) throw new Error(`the client build failed: ${r.stdout}${r.stderr}`);
	}
	return { dir, entry: join(dir, "src/cli/werk.ts"), plugin: join(dir, "scripts/verbs-plugin.ts") };
}

export type Serve = {
	url: string;
	proc: ChildProcess;
	output(): string;
	stop(): void;
};

export function killTree(proc: ChildProcess | undefined): void {
	if (!proc?.pid) return;
	const kids = (pid: number): number[] =>
		spawnSync("pgrep", ["-P", String(pid)], { encoding: "utf8" })
			.stdout.split("\n")
			.filter(Boolean)
			.flatMap((k) => [Number(k), ...kids(Number(k))]);
	for (const k of [...kids(proc.pid), proc.pid]) {
		try {
			process.kill(k, "SIGKILL");
		} catch {}
	}
}

/** Starts this checkout's `werk serve` in `cwd` on a free port. */
export async function serve(
	cwd: string,
	env: Record<string, string>,
	entry = ENTRY,
	plugin = PLUGIN,
): Promise<Serve> {
	const proc = spawn("bun", [entry, "serve", "--port", "0"], {
		cwd,
		env: cleanEnv({ ...env, BUN_OPTIONS: `--preload ${plugin}` }),
		stdio: ["ignore", "pipe", "pipe"],
	});
	let out = "";
	proc.stdout?.on("data", (c) => {
		out += c;
	});
	proc.stderr?.on("data", (c) => {
		out += c;
	});
	let port = "";
	for (let i = 0; i < 600 && !port; i++) {
		port = out.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/)?.[1] ?? "";
		if (!port) await new Promise((r) => setTimeout(r, 50));
	}
	if (!port) {
		killTree(proc);
		throw new Error(`werk serve did not start: ${out}`);
	}
	return {
		url: `http://127.0.0.1:${port}`,
		proc,
		output: () => out,
		stop: () => killTree(proc),
	};
}

export const tokenOf = (html: string) =>
	html.match(/<meta name="werk-token" content="([^"]*)"/)?.[1];

export const planned = (id: string, title: string, extra: object = {}) => ({
	type: "planned",
	id,
	title,
	blockers: [],
	column: "ready",
	...extra,
});
export const moved = (id: string, to: string) => ({
	type: "moved",
	id,
	to,
	actor: "loop",
});

/** A valid ticket file text. */
export function ticketText(
	over: Partial<{
		title: string;
		cites: string;
		build: string;
		criteria: string;
		checks: string;
	}> = {},
): string {
	const v = {
		title: "A person can reopen a card",
		cites: "map-reopen",
		build: "A person presses reopen and the card goes back to open.",
		criteria: "- [ ] A reopened card shows as open.",
		checks: "- `make test`",
		...over,
	};
	return `title: ${v.title}
cites: ${v.cites}
blocked_by:
stories: 1
touches: map view, decision log

## What to build

${v.build}

## Acceptance criteria

${v.criteria}

## Checks

${v.checks}
`;
}

/** Makes a card decided, with its own who, waiver and kill criterion. */
export function decide(p: Project, id: string, parent = "what"): void {
	p.must("edit", id, "--unchallenged", "no option weighed", "--actor", "you");
	p.must("kill", id, "--form", "revisit");
	p.must("status", id, "decided");
	void parent;
}

export { readFileSync, writeFileSync };
