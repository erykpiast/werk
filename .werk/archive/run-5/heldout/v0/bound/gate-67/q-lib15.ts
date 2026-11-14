import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanEnv, tmp } from "./q-lib.ts";

const cleanups: (() => void)[] = [];
export function cleanup() {
	for (const c of cleanups.splice(0)) try { c(); } catch {}
}
process.on("exit", cleanup);

export function opener(u: string) {
	const log = join(u, "opened.txt");
	const script = join(u, "opener.sh");
	writeFileSync(script, `#!/bin/sh\necho "$1" >> "${log}"\n`);
	chmodSync(script, 0o755);
	return { script, opened: () => { try { return readFileSync(log, "utf8").trim(); } catch { return ""; } } };
}

export type Served = { url: string; port: number; out: () => string; stop(): Promise<void>; pid: number };

const kids = (pid: number) => Bun.spawnSync(["pgrep", "-P", String(pid)]).stdout.toString().split("\n").filter(Boolean).map(Number);
function kill(pid: number) { try { process.kill(pid, "SIGKILL"); } catch {} }

/** Starts `werk serve --port 0` in the app copy's folder, the way a person starts it. */
export async function serve(app: { dir: string; entry: string }, u: string, extra: Record<string, string> = {}): Promise<Served> {
	let output = "";
	const parent = Bun.spawn(["bun", app.entry, "serve", "--port", "0"], {
		cwd: app.dir,
		env: cleanEnv({ WERK_USER_DIR: u, ...extra }),
		stdout: "pipe",
		stderr: "pipe",
	});
	const pump = async (s: ReadableStream<Uint8Array>) => { const d = new TextDecoder(); for await (const c of s) output += d.decode(c); };
	pump(parent.stdout as ReadableStream<Uint8Array>);
	pump(parent.stderr as ReadableStream<Uint8Array>);
	const kill_ = () => { for (const k of kids(parent.pid)) kill(k); kill(parent.pid); };
	cleanups.push(kill_);
	const end = Date.now() + 20000;
	let port = 0;
	while (Date.now() < end) {
		const m = output.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) { port = Number(m[1]); break; }
		if (parent.exitCode !== null) break;
		await Bun.sleep(50);
	}
	if (!port) { kill_(); console.error("FAIL: werk serve did not start: " + output); process.exit(1); }
	return {
		url: `http://127.0.0.1:${port}`, port, out: () => output, pid: parent.pid,
		async stop() { parent.kill("SIGTERM"); await Promise.race([parent.exited, Bun.sleep(5000)]); kill_(); },
	};
}

/** A second start in a folder: runs to its end. */
export async function startAgain(app: { dir: string; entry: string }, u: string, extra: Record<string, string> = {}) {
	const p = Bun.spawn(["bun", app.entry, "serve", "--port", "0"], { cwd: app.dir, env: cleanEnv({ WERK_USER_DIR: u, ...extra }), stdout: "pipe", stderr: "pipe" });
	cleanups.push(() => { for (const k of kids(p.pid)) kill(k); kill(p.pid); });
	const code = await Promise.race([p.exited, Bun.sleep(30000).then(() => -1)]);
	const out = (await new Response(p.stdout).text()) + (await new Response(p.stderr).text());
	return { code, out };
}

export type Entry = { name: string; path: string; dev: boolean; status: string; address: string; holder?: { pid: number; port?: number } };
export async function projectList(url: string): Promise<Entry[]> {
	return (await (await fetch(`${url}/projects`)).json()) as Entry[];
}
export async function token(url: string): Promise<string> {
	const html = await (await fetch(url)).text();
	return html.match(/<meta name="werk-token" content="([^"]+)"/)?.[1] ?? "";
}
export { rmSync, tmp };
