// Helpers for the server steps (14, 15): a source copy with test routes, a served process, raw requests.
import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { checkoutCopy, cleanEnv, ok, tmp } from "./lib.ts";

export const alive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};

/** A copy of the source with a few test routes on the server. The product has none of its own. */
export function copyWithTestRoutes(): string {
	const app = checkoutCopy();
	const page = join(app, "src/server/page.ts");
	writeFileSync(
		page,
		`${readFileSync(page, "utf8")}
export let testState = 0;
export const testRoutes: Route[] = [
	{ method: "POST", path: "/test/change", handle: () => { testState++; return new Response("changed " + testState); } },
	{ method: "POST", path: "/test/throw", handle: () => { throw new Error("boom"); } },
	{ method: "GET", path: "/test/answer", handle: () => new Response("answer-one:" + process.pid) },
];
`,
	);
	const live = join(app, "src/server/live.ts");
	let src = readFileSync(live, "utf8");
	src = src.replace('import { pageRoute } from "./page.ts";', 'import { pageRoute, testRoutes } from "./page.ts";');
	src = src.replace("[pageRoute(live.token), ...extra]", "[pageRoute(live.token), ...testRoutes, ...extra]");
	writeFileSync(live, src);
	return app;
}

/** A program that records the address it is asked to open, one per line, in `file`. */
export function opener(file: string): string {
	const prog = join(tmp(), "opener.sh");
	writeFileSync(prog, `#!/bin/sh\necho "$1" >> "${file}"\n`);
	chmodSync(prog, 0o755);
	return prog;
}

export type Served = {
	parent: ReturnType<typeof Bun.spawn>;
	url: string;
	port: number;
	out: () => string;
	childPids: () => number[];
	cleanup: () => void;
};
const started: Served[] = [];
process.on("exit", () => {
	for (const s of started) s.cleanup();
});

/** Starts `werk serve --port 0` of the checkout at `entryRoot` in `cwd`, with its own per-user folder. */
export async function serve(entryRoot: string, cwd: string, userDir: string, env: Record<string, string> = {}): Promise<Served> {
	let output = "";
	// The serve child runs again from the folder it was started in, and Bun reads the verbs preload from there.
	if (cwd !== entryRoot) writeFileSync(join(cwd, "bunfig.toml"), `preload = ["${join(entryRoot, "scripts/verbs-plugin.ts")}"]\n`);
	const parent = Bun.spawn(["bun", join(entryRoot, "src/cli/werk.ts"), "serve", "--port", "0"], {
		cwd,
		env: cleanEnv({ WERK_USER_DIR: userDir, WERK_OPEN: "true", ...env }),
		stdout: "pipe",
		stderr: "pipe",
	});
	const pump = async (s: ReadableStream<Uint8Array>) => {
		const dec = new TextDecoder();
		for await (const c of s) output += dec.decode(c);
	};
	pump(parent.stdout as ReadableStream<Uint8Array>);
	pump(parent.stderr as ReadableStream<Uint8Array>);
	const end = Date.now() + 20000;
	let port = 0;
	while (Date.now() < end) {
		const m = output.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) {
			port = Number(m[1]);
			break;
		}
		if (parent.exitCode !== null) break;
		await Bun.sleep(50);
	}
	const childPids = () =>
		Bun.spawnSync(["pgrep", "-P", String(parent.pid)]).stdout.toString().split("\n").filter(Boolean).map(Number);
	const s: Served = {
		parent,
		url: `http://127.0.0.1:${port}`,
		port,
		out: () => output,
		childPids,
		cleanup() {
			for (const p of childPids()) {
				try {
					process.kill(p, "SIGKILL");
				} catch {}
			}
			try {
				process.kill(parent.pid, "SIGKILL");
			} catch {}
		},
	};
	started.push(s);
	if (!port) {
		ok(false, `werk serve did not start: ${output}`);
		process.exit(1);
	}
	return s;
}

export async function tokenOf(url: string): Promise<string> {
	const html = await (await fetch(url)).text();
	const t = html.match(/<meta name="werk-token" content="([^"]+)"/)?.[1];
	if (!t) {
		ok(false, `no token in the page: ${html}`);
		process.exit(1);
	}
	return t;
}

/** One raw HTTP request, so the test sets the Host header itself. */
export function raw(port: number, method: string, path: string, headers: Record<string, string>, body = ""): Promise<{ status: number; body: string }> {
	return new Promise((resolve, reject) => {
		const sock = connect(port, "127.0.0.1");
		let data = "";
		sock.on("connect", () => {
			const h = { ...headers, connection: "close", "content-length": String(Buffer.byteLength(body)) };
			sock.write(`${method} ${path} HTTP/1.1\r\n${Object.entries(h).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\n${body}`);
		});
		sock.on("data", (d) => {
			data += d.toString();
		});
		sock.on("error", reject);
		sock.on("close", () => resolve({ status: Number(data.match(/^HTTP\/1\.1 (\d+)/)?.[1] ?? 0), body: data.split("\r\n\r\n").slice(1).join("\r\n\r\n") }));
	});
}

export const postJson = (url: string, token: string | undefined, body: unknown) =>
	fetch(url, {
		method: "POST",
		headers: { "content-type": "application/json", ...(token ? { "x-werk-token": token } : {}) },
		body: JSON.stringify(body),
	});

export { rmSync };

/** Runs `werk serve --port 0` until it exits (a start that hands off, or fails), with a time limit. */
export function serveOnce(entryRoot: string, cwd: string, userDir: string, env: Record<string, string> = {}) {
	if (cwd !== entryRoot) writeFileSync(join(cwd, "bunfig.toml"), `preload = ["${join(entryRoot, "scripts/verbs-plugin.ts")}"]\n`);
	const r = Bun.spawnSync(["bun", join(entryRoot, "src/cli/werk.ts"), "serve", "--port", "0"], {
		cwd,
		env: cleanEnv({ WERK_USER_DIR: userDir, ...env }),
		stdout: "pipe",
		stderr: "pipe",
		timeout: 30000,
	});
	return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString(), timedOut: r.exitCode === null };
}
