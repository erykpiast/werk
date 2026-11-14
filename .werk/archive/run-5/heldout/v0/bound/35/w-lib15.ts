import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, cleanEnv, gitInit, root, tmp } from "./w-lib.ts";

const plugin = join(root, "scripts/verbs-plugin.ts");
const entry = join(root, "src/cli/werk.ts");

export type Env = { user: string; opener: string; opened: string };

/** A fresh per-user folder and a browser opener that records what it opens. */
export function machine(): Env {
	const user = tmp("werk-heldout-w15-user-");
	const opened = join(user, "opened.txt");
	const opener = join(user, "opener.sh");
	writeFileSync(opener, `#!/bin/sh\necho "$1" >> "${opened}"\n`);
	chmodSync(opener, 0o755);
	return { user, opener, opened };
}

/** A git folder with the given name, inside its own parent. */
export function folder(name: string, parentParts: string[] = []): string {
	const base = tmp("werk-heldout-w15-");
	const dir = join(base, ...parentParts, name);
	mkdirSync(dir, { recursive: true });
	gitInit(dir);
	return realpathSync(dir);
}

export type Server = { proc: ReturnType<typeof Bun.spawn>; port: number; url: string; out: () => string; stop(): void };

const running: Server[] = [];
process.on("exit", () => {
	for (const s of running) s.stop();
});

/** Starts `werk serve` from this checkout's own source in `cwd`, in one process (hot mode serves directly). */
export async function startServer(cwd: string, m: Env, extraEnv: Record<string, string> = {}, bunEntry = entry, pluginPath = plugin): Promise<Server> {
	let out = "";
	const proc = Bun.spawn(["bun", "--hot", "--preload", pluginPath, bunEntry, "serve", "--port", "0"], {
		cwd,
		env: cleanEnv({ WERK_USER_DIR: m.user, WERK_OPEN: m.opener, ...extraEnv }),
		stdout: "pipe",
		stderr: "pipe",
	});
	const pump = async (s: ReadableStream<Uint8Array>) => {
		const dec = new TextDecoder();
		for await (const c of s) out += dec.decode(c);
	};
	pump(proc.stdout as ReadableStream<Uint8Array>);
	pump(proc.stderr as ReadableStream<Uint8Array>);
	const end = Date.now() + 20000;
	let port = 0;
	while (Date.now() < end) {
		const mm = out.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (mm) {
			port = Number(mm[1]);
			break;
		}
		if (proc.exitCode !== null) break;
		await Bun.sleep(50);
	}
	const server: Server = {
		proc,
		port,
		url: `http://127.0.0.1:${port}`,
		out: () => out,
		stop: () => {
			try {
				proc.kill("SIGKILL");
			} catch {}
		},
	};
	running.push(server);
	check(port !== 0, "werk serve did not start in " + cwd + ": " + out);
	return server;
}

/** Runs a start that must end by itself; returns its exit code and output. */
export async function runServe(cwd: string, m: Env, extraEnv: Record<string, string> = {}, bunEntry = entry, pluginPath = plugin) {
	const proc = Bun.spawn(["bun", "--hot", "--preload", pluginPath, bunEntry, "serve", "--port", "0"], {
		cwd,
		env: cleanEnv({ WERK_USER_DIR: m.user, WERK_OPEN: m.opener, ...extraEnv }),
		stdout: "pipe",
		stderr: "pipe",
	});
	const timer = setTimeout(() => proc.kill("SIGKILL"), 30000);
	const code = await proc.exited;
	clearTimeout(timer);
	const out = (await new Response(proc.stdout).text()) + (await new Response(proc.stderr).text());
	return { code, out };
}

export type Listed = { name: string; path: string; status: string; dev: boolean; holder?: { pid: number; port?: number }; address?: string };

export async function projectList(url: string): Promise<Listed[]> {
	return (await (await fetch(`${url}/projects`)).json()) as Listed[];
}

export async function token(url: string): Promise<string> {
	const html = await (await fetch(`${url}/`)).text();
	const t = html.match(/<meta name="werk-token" content="([^"]+)"/)?.[1];
	check(!!t, "no token in the page");
	return t as string;
}

export async function addProject(url: string, path: string) {
	const r = await fetch(`${url}/projects`, {
		method: "POST",
		headers: { "x-werk-token": await token(url), "content-type": "application/json" },
		body: JSON.stringify({ path }),
	});
	return { status: r.status, body: (await r.json()) as Listed & { error?: string } };
}

export const readOpened = (m: Env) => (existsSync(m.opened) ? readFileSync(m.opened, "utf8").trim() : "");

/** A copy of this checkout's source as a git folder: the "werk checkout" of a dev-mode start. */
export function checkoutCopy(): string {
	const dir = tmp("werk-heldout-w15-checkout-");
	for (const n of ["src", "scripts", "package.json", "bunfig.toml", "tsconfig.json", ".bun-version"])
		cpSync(join(root, n), join(dir, n), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	gitInit(dir);
	return dir;
}
export const entryOf = (checkout: string) => join(checkout, "src/cli/werk.ts");
export const pluginOf = (checkout: string) => join(checkout, "scripts/verbs-plugin.ts");
