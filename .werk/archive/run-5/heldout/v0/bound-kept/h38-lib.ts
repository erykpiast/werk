// Helpers of the reviewer steps: copy $WERK_BASE, run this checkout's command line, the fake agent as `claude`, the person's accept in the map.
import { type ChildProcess, spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const entry = join(root, "server/werk.ts");
const FAKE_BIN = join(root, "test/fake-agent/bin");
const fails: string[] = [];
export const check = (ok: unknown, msg: string) => {
	if (!ok) {
		fails.push(msg);
		console.error(`FAIL: ${msg}`);
	}
};
export const need = (ok: unknown, msg: string) => {
	if (!ok) {
		console.error(`FAIL: ${msg}`);
		process.exit(1);
	}
};
export const finish = () => {
	if (fails.length) process.exit(1);
	console.log("ok");
	process.exit(0);
};

export type Project = ReturnType<typeof project>;
export function project() {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(join(base, ".git"))) {
		console.error("FAIL: WERK_BASE is not a base project");
		process.exit(1);
	}
	const parent = realpathSync(mkdtempSync(join(tmpdir(), "h38-")));
	const dir = join(parent, "proj");
	cpSync(base, dir, { recursive: true });
	const werk = (...args: string[]) => {
		const r = Bun.spawnSync(["bun", entry, ...args], { cwd: dir, stdout: "pipe", stderr: "pipe", timeout: 60000 });
		return { code: r.exitCode ?? -1, all: r.stdout.toString() + r.stderr.toString() };
	};
	const run = (label: string, ...args: string[]) => {
		const r = werk(...args);
		need(r.code === 0, `${label}: werk ${args.join(" ")} -> exit ${r.code}: ${r.all.trim()}`);
		return r;
	};
	const card = (id: string, title: string, extra: string[] = []) => {
		run(`add ${id}`, "add", id, "--title", title, "--who", "me", "--parent", "what", ...extra);
		run(`accept ${id}`, "accept", id, "--actor", "you");
	};
	const decide = (id: string) => {
		run(`kill ${id}`, "kill", id, "--form", "revisit");
		run(`decide ${id}`, "status", id, "decided");
	};
	const decided = (id: string, title: string, body: string, deps: [string, string][] = []) => {
		card(id, title, ["--body", body]);
		for (const [to, why] of deps) run(`link ${id} ${to}`, "link", id, to, "--type", "depends_on", "--why", why);
		decide(id);
	};
	/** Stages a change of the body of a decided card: one block kept, one elaborated. */
	const amend = (id: string) =>
		run(`propose ${id}`, "propose", id, "--why", "Count more", "--ops", JSON.stringify([
			{ tag: "elaborated", old: "One", new: "One" },
			{ tag: "elaborated", old: "Two", new: "Two, and three" },
		]));
	return { dir, parent, werk, run, card, decide, decided, amend, show: (id: string) => werk("show", id).all };
}

export type Rec = { kind: string; role: string; [k: string]: unknown };
export function script(p: Project, replies: unknown[][]): string {
	const path = join(p.parent, "fake-script.json");
	writeFileSync(path, JSON.stringify({ roles: { reviewer: { replies } } }));
	return path;
}
export function records(path: string): Rec[] {
	const f = `${path}.launches.jsonl`;
	if (!existsSync(f)) return [];
	return readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
export async function until(ok: () => boolean, ms = 15000) {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		if (ok()) return true;
		await Bun.sleep(50);
	}
	return ok();
}
export const DONE = { event: { type: "result", subtype: "success", result: "done" } };

export type Server = { url: string; token: string; stop(): Promise<void> };
/** Starts this checkout's server in the project, with the fake agent as `claude`. */
export async function serveWithFake(p: Project, scriptPath: string): Promise<Server> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("WERK_") && !k.startsWith("GIT_")) env[k] = v;
	env.PATH = `${FAKE_BIN}:${env.PATH}`;
	env.WERK_FAKE_AGENT_SCRIPT = scriptPath;
	const proc: ChildProcess = spawn("bun", [entry, "serve", "--port", "0"], { cwd: p.dir, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
	let out = "";
	proc.stdout?.on("data", (c) => (out += c));
	proc.stderr?.on("data", (c) => (out += c));
	let port = 0;
	const end = Date.now() + 30000;
	while (Date.now() < end && !port) {
		port = Number(out.match(/listening on http:\/\/127\.0\.0\.1:(\d+)/)?.[1] ?? 0);
		if (proc.exitCode !== null) break;
		await Bun.sleep(50);
	}
	const stop = async () => {
		try {
			process.kill(-(proc.pid as number), "SIGKILL");
		} catch {}
	};
	if (!port) {
		await stop();
		console.error(`FAIL: the server did not start: ${out}`);
		process.exit(1);
	}
	const url = `http://127.0.0.1:${port}`;
	const html = await (await fetch(`${url}/`)).text();
	const token = html.match(/<meta name="werk-token" content="([^"]*)"/)?.[1];
	if (!token) {
		await stop();
		console.error(`FAIL: the page has no token: ${html.slice(0, 300)}`);
		process.exit(1);
	}
	return { url, token, stop };
}
/** The person's accept in the map: the page's request, with the page's token. */
export const acceptInMap = (s: Server, id: string) =>
	fetch(`${s.url}/act/accept/${id}`, { method: "POST", headers: { "x-werk-token": s.token } });
