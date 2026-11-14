// Helpers of the held-out tests of ticket v0/21. Node modules only: Playwright runs them under Node.
// Each test copies the base project from $WERK_BASE and starts this checkout's own command line.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

export const ROOT = resolve(import.meta.dirname, "..");
export const FAKE_DIR = join(ROOT, "test", "fake-agent", "bin");

const tmp = (prefix: string) => realpathSync(mkdtempSync(join(tmpdir(), prefix)));

/** The environment of a child: no variable of werk, of the agent or of git from the outer run, the fake agent first, the role chat. */
export function env(extra: Record<string, string> = {}, front: string[] = [FAKE_DIR]): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		const up = k.toUpperCase();
		if (v === undefined || up.startsWith("WERK") || up.startsWith("CLAUDE") || up.startsWith("ANTHROPIC") || up.startsWith("GIT_")) continue;
		out[k] = v;
	}
	const rest = (out.PATH ?? "").split(delimiter).filter((d) => d !== "" && d !== FAKE_DIR);
	out.PATH = [...front, ...(front.includes(FAKE_DIR) ? [] : [FAKE_DIR]), ...rest].join(delimiter);
	out.WERK_AGENT_ROLE = "chat";
	return { ...out, ...extra };
}

/** A copy of the base project in its own folder. */
export function project(): string {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(join(base, ".git"))) throw new Error("WERK_BASE is not set to a base project");
	const dir = join(tmp("hd21-proj-"), "proj");
	cpSync(base, dir, { recursive: true });
	return dir;
}

/** A copy of the repository in its own folder. node_modules is a real folder of links, so no install writes into the checkout. */
export function repoCopy(): string {
	const dir = tmp("hd21-repo-");
	const skip = new Set(["node_modules", ".git", ".werk-heldout", "dist", "test-results", "coverage", ".werk"]);
	for (const name of readdirSync(ROOT)) {
		if (skip.has(name)) continue;
		cpSync(join(ROOT, name), join(dir, name), { recursive: true });
	}
	spawnSync("git", ["init", "-q"], { cwd: dir });
	const modules = join(dir, "node_modules");
	mkdirSync(modules);
	for (const name of readdirSync(join(ROOT, "node_modules"))) {
		if (name !== ".vite") symlinkSync(join(ROOT, "node_modules", name), join(modules, name));
	}
	mkdirSync(join(modules, ".vite"));
	return dir;
}

export interface Serve {
	url: string;
	output(): string;
	stop(): void;
}

function killTree(proc: ChildProcess): void {
	if (!proc.pid) return;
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

/** Runs `werk serve` of the app in `appRoot` on the project, and resolves once it prints its address. */
export async function serve(appRoot: string, cwd: string, dev: boolean): Promise<Serve> {
	const proc = spawn("bun", [join(appRoot, "server", "werk.ts"), "serve", "--port", "0"], {
		cwd,
		env: env(dev ? { WERK_DEV: "1" } : {}),
		stdio: ["ignore", "pipe", "pipe"],
	});
	let out = "";
	for (const s of [proc.stdout, proc.stderr])
		s?.on("data", (c) => {
			out += c;
		});
	let port = "";
	for (let i = 0; i < 1200 && !port; i++) {
		port = /listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(out)?.[1] ?? "";
		if (!port) await new Promise((r) => setTimeout(r, 50));
	}
	if (!port) {
		killTree(proc);
		throw new Error(`werk serve did not print an address:\n${out}`);
	}
	return { url: `http://127.0.0.1:${port}`, output: () => out, stop: () => killTree(proc) };
}

export function removeAll(...dirs: string[]): void {
	for (const d of dirs) rmSync(d, { recursive: true, force: true });
}

export { chmodSync, mkdirSync, tmp, writeFileSync };
