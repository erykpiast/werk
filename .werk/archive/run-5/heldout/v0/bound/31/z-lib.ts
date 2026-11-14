import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
	cpSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");

export function check(ok: boolean, msg: string): void {
	if (!ok) {
		console.error("FAIL: " + msg);
		process.exit(1);
	}
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function tmp(prefix: string): string {
	return realpathSync(mkdtempSync(join(tmpdir(), prefix)));
}

/** Runs this checkout's own command line from the checkout root. */
export function werk(args: string[], env: Record<string, string> = {}) {
	const p = Bun.spawnSync(["bun", "src/cli/werk.ts", ...args], {
		cwd: root,
		env: { ...process.env, ...env },
		stdout: "pipe",
		stderr: "pipe",
	});
	return {
		code: p.exitCode,
		stdout: p.stdout.toString(),
		stderr: p.stderr.toString(),
		out: p.stdout.toString() + p.stderr.toString(),
	};
}

/** A fresh project folder, and the env that points the command line at its map. */
export function project() {
	const dir = tmp("werk-heldout-z-");
	execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
	const env = { WERK_LOG: join(dir, ".werk", "log.jsonl") };
	return { dir, env };
}

/** A copy of the source, with a test route added to the server of the copy. */
export function appCopy(routesSource: string) {
	const dir = tmp("werk-heldout-app-");
	for (const n of [
		"src",
		"scripts",
		"package.json",
		"bunfig.toml",
		"tsconfig.json",
		".bun-version",
	]) {
		cpSync(join(root, n), join(dir, n), { recursive: true });
	}
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	const routesFile = join(dir, "src", "server", "test-routes.ts");
	writeFileSync(routesFile, routesSource);
	const live = join(dir, "src", "server", "live.ts");
	let text = readFileSync(live, "utf8");
	text = text.replace(
		'import { pageRoute } from "./page.ts";',
		'import { pageRoute } from "./page.ts";\nimport { testRoutes } from "./test-routes.ts";',
	);
	text = text.replace(
		"...(options.routes ?? [])",
		"...testRoutes, ...(options.routes ?? [])",
	);
	check(
		text.includes("testRoutes, "),
		"could not add the test route to the copy",
	);
	writeFileSync(live, text);
	return { dir, entry: join(dir, "src", "cli", "werk.ts"), routesFile };
}

export type Serve = {
	parent: ChildProcess;
	port: number;
	url: string;
	log: () => string;
	token: () => Promise<string>;
	childPids: () => number[];
	cleanup: () => void;
};

export function childPids(pid: number): number[] {
	return Bun.spawnSync(["pgrep", "-P", String(pid)])
		.stdout.toString()
		.split("\n")
		.filter(Boolean)
		.map(Number);
}

export function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** Runs `werk serve` of an entry file in a project, and waits for its address line. */
export async function startServe(
	entry: string,
	proj: { dir: string; env: Record<string, string> },
): Promise<Serve> {
	const env = { ...process.env, ...proj.env };
	const cwd = resolve(entry, "..", "..", ".."); // the copy, where bunfig loads the verbs
	const init = Bun.spawnSync(["bun", entry, "init"], { cwd, env });
	if (init.exitCode !== 0 && !init.stderr.toString().includes("already exists"))
		check(false, "werk init failed: " + init.stderr.toString());
	let out = "";
	const parent = spawn("bun", [entry, "serve", "--port", "0"], {
		cwd,
		env,
	});
	parent.stdout?.on("data", (c) => {
		out += c;
	});
	parent.stderr?.on("data", (c) => {
		out += c;
	});
	let port = 0;
	for (let i = 0; i < 200 && !port; i++) {
		const m = /serves on http:\/\/127\.0\.0\.1:(\d+)/.exec(out);
		if (m) port = Number(m[1]);
		else await sleep(50);
	}
	check(port > 0, "werk serve printed no address. Output:\n" + out);
	const url = `http://127.0.0.1:${port}`;
	return {
		parent,
		port,
		url,
		log: () => out,
		token: async () => {
			const html = await (await fetch(url + "/")).text();
			const t = /<meta name="[^"]*" content="([^"]+)"/.exec(html)?.[1];
			check(!!t, "no token on the page: " + html);
			return t as string;
		},
		childPids: () => childPids(parent.pid as number),
		cleanup: () => {
			for (const p of childPids(parent.pid as number))
				try {
					process.kill(p, "SIGKILL");
				} catch {}
			try {
				parent.kill("SIGKILL");
			} catch {}
		},
	};
}

/** A raw request with a chosen Host header. */
export function rawRequest(
	port: number,
	method: string,
	path: string,
	headers: Record<string, string>,
): Promise<string> {
	return new Promise((res, rej) => {
		const s = connect(port, "127.0.0.1");
		let data = "";
		s.on("data", (c) => {
			data += c;
		});
		s.on("close", () => res(data));
		s.on("error", rej);
		const h = Object.entries(headers)
			.map(([k, v]) => `${k}: ${v}\r\n`)
			.join("");
		s.write(
			`${method} ${path} HTTP/1.1\r\n${h}Content-Length: 0\r\nConnection: close\r\n\r\n`,
		);
	});
}

export const ROUTES = `import type { Route } from "./handler.ts";
let count = 0;
export const testRoutes: Route[] = [
	{ method: "POST", path: "/test-change", handle: () => new Response("changed " + ++count) },
	{ method: "GET", path: "/test-count", handle: () => new Response(String(count)) },
	{ method: "POST", path: "/test-throw", handle: () => { throw new Error("test route throws"); } },
	{ method: "GET", path: "/test-answer", handle: () => new Response("answer one") },
];
`;
