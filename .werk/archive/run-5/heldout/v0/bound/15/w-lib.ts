import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");
const entryOf = (checkout: string) => ["bun", join(checkout, "src/cli/werk.ts")];
/** The serve verb starts a child in the project folder, so the verbs plugin goes in by the environment. */
export const bunOptions = (checkout: string = root) => ({ BUN_OPTIONS: `--preload=${join(checkout, "scripts/verbs-plugin.ts")}` });
export const spawnWerk = (cwd: string, args: string[], env: Record<string, string>, timeout: number) =>
	Bun.spawnSync(entryOf(root).concat(args), { cwd, env: { ...process.env, ...bunOptions(), ...env }, stdout: "pipe", stderr: "pipe", timeout });

export function tmp(): string {
	return realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-w-")));
}

export function check(ok: boolean, msg: string) {
	if (!ok) {
		console.error("FAIL: " + msg);
		process.exit(1);
	}
}

export function gitRepo(dir: string): string {
	mkdirSync(dir, { recursive: true });
	Bun.spawnSync(["git", "init", "-q", "-b", "main"], { cwd: dir });
	return dir;
}

/** Runs this checkout's own command line in `cwd`; stdout and stderr are joined. */
export function werk(cwd: string, args: string[], env: Record<string, string> = {}) {
	const p = Bun.spawnSync([...entryOf(root), ...args], { cwd, env: { ...process.env, ...bunOptions(), ...env }, stdout: "pipe", stderr: "pipe" });
	return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
}

export function project(): string {
	const d = tmp();
	const r = werk(d, ["init"]);
	check(r.code === 0, "werk init: " + r.out);
	return d;
}

export const logLines = (d: string) => readFileSync(join(d, ".werk/log.jsonl"), "utf8").trim().split("\n");

export function must(d: string, args: string[]) {
	const r = werk(d, args);
	check(r.code === 0, `werk ${args.join(" ")} exits 0, got ${r.code}: ${r.out}`);
	return r.out;
}

export function add(d: string, id: string, extra: string[] = [], parent?: string, body = `Body of ${id}`) {
	return must(d, ["add", id, "--title", `Title ${id}`, "--why", "because", "--body", body, ...(parent ? ["--parent", parent] : []), ...extra]);
}
/** The person accepts a ghost: the accept operation of v0/07. */
export const accept = (d: string, id: string) => must(d, ["accept", id]);
/** A card reaches decided through the decide check of v0/08. */
export const decide = (d: string, id: string) => must(d, ["decide", id]);
export const show = (d: string, id: string) => must(d, ["show", id]);

/** A real card: added, then accepted. */
export function real(d: string, id: string, parent?: string, extra: string[] = []) {
	add(d, id, extra, parent);
	accept(d, id);
}

export type Served = { url: string; port: number; out: () => string; stop(): void };

/** Starts this checkout's `werk serve` in `cwd` with its own user folder; the port is chosen by the system. */
export async function serve(cwd: string, userDir: string, env: Record<string, string> = {}, checkout = root): Promise<Served> {
	let output = "";
	const proc = Bun.spawn([...entryOf(checkout), "serve", "--port", "0"], {
		cwd,
		env: { ...process.env, ...bunOptions(checkout), WERK_USER_DIR: userDir, ...env },
		stdout: "pipe",
		stderr: "pipe",
	});
	const pump = async (s: ReadableStream<Uint8Array>) => {
		const dec = new TextDecoder();
		for await (const c of s) output += dec.decode(c);
	};
	pump(proc.stdout as ReadableStream<Uint8Array>);
	pump(proc.stderr as ReadableStream<Uint8Array>);
	let stopped = false;
	let port = 0;
	const end = Date.now() + 20000;
	while (Date.now() < end && !port) {
		const m = output.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) port = Number(m[1]);
		else await Bun.sleep(50);
	}
	const stop = () => {
		if (stopped) return;
		stopped = true;
		for (const p of Bun.spawnSync(["pgrep", "-P", String(proc.pid)]).stdout.toString().split("\n").filter(Boolean))
			try { process.kill(Number(p), "SIGKILL"); } catch {}
		try { process.kill(proc.pid, "SIGKILL"); } catch {}
	};
	// check() exits the process, so a server is stopped on exit too.
	process.on("exit", stop);
	if (!port) {
		stop();
		check(false, "werk serve did not start: " + output);
	}
	return { url: `http://127.0.0.1:${port}`, port, out: () => output, stop };
}

export async function tokenOf(url: string): Promise<string> {
	const html = await (await fetch(url + "/")).text();
	const t = html.match(/<meta name="werk-token" content="([^"]+)"/)?.[1];
	check(!!t, "no token in the page: " + html);
	return t as string;
}

export const projects = async (url: string) => (await (await fetch(url + "/projects")).json()) as any[];

export async function addProject(url: string, path: string) {
	return fetch(url + "/projects", {
		method: "POST",
		headers: { "x-werk-token": await tokenOf(url), "content-type": "application/json" },
		body: JSON.stringify({ path }),
	});
}

/** A copy of this checkout's source, so a dev-mode start never writes into the real checkout. */
export function checkoutCopy(): string {
	const d = join(tmp(), "werkcopy");
	mkdirSync(d);
	for (const n of ["src", "scripts", "client", "package.json", "bunfig.toml", "tsconfig.json", ".bun-version"])
		if (existsSync(join(root, n))) cpSync(join(root, n), join(d, n), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(d, "node_modules"));
	gitRepo(d);
	return d;
}

export function opener(dir: string): { script: string; record: string } {
	const record = join(dir, "opened.txt");
	const script = join(dir, "opener.sh");
	writeFileSync(script, `#!/bin/sh\necho "$1" >> "${record}"\n`);
	chmodSync(script, 0o755);
	return { script, record };
}
