// Helpers of the steps of v0/22: a copy of the base project, a server on it with a scripted agent first on PATH, and checks.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

export const root = join(import.meta.dirname, "..");
export const fakeBin = join(root, "test", "fake-agent", "bin");
export const gatedBin = join(import.meta.dirname, "hd22-agent");

let failures = 0;
export function check(ok: unknown, what: string): boolean {
	console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
	if (!ok) failures++;
	return !!ok;
}
export function finish(): never {
	process.exit(failures === 0 ? 0 : 1);
}
export function need(ok: unknown, what: string): void {
	if (check(ok, what)) return;
	finish();
}

export const temp = (prefix: string) => mkdtempSync(join(realpathSync(tmpdir()), prefix));

/** A copy of the base project in a folder of its own. */
export function copyBase(): string {
	const base = process.env.WERK_BASE;
	if (!base) throw new Error("WERK_BASE is not set");
	const dir = temp("hd22-project-");
	cpSync(base, dir, { recursive: true });
	return dir;
}

export function werkIn(dir: string, ...args: string[]): string {
	return execFileSync("bun", [join(root, "server", "werk.ts"), ...args], { cwd: dir, encoding: "utf8", env: { ...process.env, HOME: temp("hd22-home-") } });
}

export interface Server {
	url: string;
	dir: string;
	stop(): Promise<void>;
}

/** Starts the server of this checkout on `dir` in dev mode (no build is written), with the agent folder first on PATH. */
export async function startServer(dir: string, agentBin: string, extra: Record<string, string> = {}): Promise<Server> {
	const home = temp("hd22-home-");
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env))
		if (v !== undefined && !/^(WERK|CLAUDE|ANTHROPIC|GIT_)/i.test(k)) env[k] = v;
	env.PATH = [agentBin, ...(env.PATH ?? "").split(delimiter).filter((d) => d !== agentBin)].join(delimiter);
	env.HOME = home;
	env.WERK_DEV = "1";
	Object.assign(env, extra);
	const child: ChildProcess = spawn("bun", [join(root, "server", "werk.ts"), "serve", "--port", "0"], {
		cwd: dir,
		env,
		stdio: ["ignore", "pipe", "pipe"],
		detached: true,
	});
	let text = "";
	for (const s of [child.stdout, child.stderr]) s?.on("data", (c) => (text += c));
	const stop = async () => {
		try {
			if (child.pid) process.kill(-child.pid, "SIGTERM");
		} catch {}
		await new Promise((done) => {
			if (child.exitCode !== null) done(null);
			else child.once("exit", done);
			setTimeout(() => done(null), 5000).unref();
		});
		try {
			if (child.pid) process.kill(-child.pid, "SIGKILL");
		} catch {}
		rmSync(home, { recursive: true, force: true });
	};
	const port = await new Promise<number>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`the server did not listen:\n${text}`)), 60_000);
		const look = () => {
			const m = /listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(text);
			if (m) {
				clearTimeout(timer);
				resolve(Number(m[1]));
			}
		};
		child.stdout?.on("data", look);
		child.once("exit", () => {
			clearTimeout(timer);
			reject(new Error(`the server exited before it listened:\n${text}`));
		});
	}).catch(async (e) => {
		await stop();
		throw e;
	});
	return { url: `http://127.0.0.1:${port}`, dir, stop };
}

export function scriptFile(script: unknown): string {
	const file = join(temp("hd22-script-"), "script.json");
	writeFileSync(file, JSON.stringify(script));
	return file;
}
