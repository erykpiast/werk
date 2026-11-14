import { chmodSync, mkdirSync, readFileSync, realpathSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { check, root, tmp } from "./w-lib.ts";

export { check, root, tmp };

const entryOf = (app: string) => ["bun", "--preload", join(app, "scripts/verbs-plugin.ts"), join(app, "src/cli/werk.ts")];
const preloadOf = (app: string) => ({ BUN_OPTIONS: `--preload ${join(app, "scripts/verbs-plugin.ts")}` });
const stops = new Set<() => void>();
// A failed check exits the process at once; no server may outlive the test.
process.on("exit", () => {
	for (const f of stops) f();
});

/** A real folder with a git repository inside. */
export function repo(name: string, parent = tmp()): string {
	const dir = join(parent, name);
	mkdirSync(dir, { recursive: true });
	Bun.spawnSync(["git", "init", "-q", "-b", "main"], { cwd: dir });
	return realpathSync(dir);
}

/** A program that appends its first argument to a file, in place of the browser opener. */
export function opener(): { program: string; opened: () => string[] } {
	const dir = tmp();
	const log = join(dir, "opened.txt");
	const program = join(dir, "opener.sh");
	writeFileSync(program, `#!/bin/sh\necho "$1" >> "${log}"\n`);
	chmodSync(program, 0o755);
	return { program, opened: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : []) };
}

export type Server = { port: number; url: string; out: () => string; stop(): void };

/** Starts this checkout's own `werk serve` in `cwd`, with its own user folder, and waits for its port. */
export async function serve(cwd: string, env: Record<string, string>, extra: string[] = [], app = root): Promise<Server> {
	let output = "";
	const parent = Bun.spawn([...entryOf(app), "serve", "--port", "0", ...extra], {
		cwd,
		env: { ...process.env, ...preloadOf(app), WERK_DEV: "", ...env },
		stdout: "pipe",
		stderr: "pipe",
	});
	const pump = async (s: ReadableStream<Uint8Array>) => {
		const dec = new TextDecoder();
		for await (const c of s) output += dec.decode(c);
	};
	pump(parent.stdout as ReadableStream<Uint8Array>);
	pump(parent.stderr as ReadableStream<Uint8Array>);
	let stop: () => void;
	stop = () => {
		stops.delete(stop);
		for (const p of Bun.spawnSync(["pgrep", "-P", String(parent.pid)]).stdout.toString().split("\n").filter(Boolean))
			try { process.kill(Number(p), "SIGKILL"); } catch {}
		try { process.kill(parent.pid, "SIGKILL"); } catch {}
	};
	stops.add(stop);
	const end = Date.now() + 20000;
	let port = 0;
	while (Date.now() < end && parent.exitCode === null) {
		const m = output.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) { port = Number(m[1]); break; }
		await Bun.sleep(50);
	}
	if (!port) { stop(); check(false, "werk serve did not start: " + output); }
	return { port, url: `http://127.0.0.1:${port}`, out: () => output, stop };
}

/** Runs `werk serve` to its end (a second start, or a start that fails). */
export function serveOnce(cwd: string, env: Record<string, string>, app = root) {
	const r = Bun.spawnSync([...entryOf(app), "serve", "--port", "0"], { cwd, env: { ...process.env, ...preloadOf(app), WERK_DEV: "", ...env }, stdout: "pipe", stderr: "pipe", timeout: 30000 });
	return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
}

export type Entry = { name: string; path: string; dev: boolean; status: string; holder?: { pid: number; port?: number }; address: string };

export async function projects(s: Server): Promise<Entry[]> {
	const r = await fetch(s.url + "/projects");
	check(r.status === 200, "project list answers 200, got " + r.status);
	return (await r.json()) as Entry[];
}

export async function token(s: Server): Promise<string> {
	const html = await (await fetch(s.url + "/")).text();
	const t = html.match(/<meta name="werk-token" content="([^"]+)"/)?.[1];
	check(!!t, "token in the page");
	return t as string;
}

export async function addProject(s: Server, path: string) {
	return fetch(s.url + "/projects", { method: "POST", headers: { "x-werk-token": await token(s), "content-type": "application/json" }, body: JSON.stringify({ path }) });
}

export const listFile = (userDir: string) => join(userDir, "projects.json");
