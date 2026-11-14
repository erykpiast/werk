import { cpSync, mkdtempSync, realpathSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");
const entry = ["bun", "--preload", join(root, "scripts/verbs-plugin.ts"), join(root, "src/cli/werk.ts")];
export const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-r-")));

const failures: string[] = [];
export function ok(cond: boolean, msg: string) {
	if (!cond) {
		failures.push(msg);
		console.error("FAIL: " + msg);
	}
	return cond;
}
export function done(): never {
	process.exit(failures.length === 0 ? 0 : 1);
}
export function must(cond: boolean, msg: string) {
	if (!ok(cond, msg)) process.exit(1);
}
export function cleanEnv(extra: Record<string, string> = {}) {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v === undefined || k.startsWith("WERK_") || k.startsWith("GIT_")) continue;
		env[k] = v;
	}
	return { ...env, ...extra };
}
export type Proj = { dir: string; u: string; log: string };
export function project(init = true): Proj {
	const dir = tmp();
	const u = tmp();
	Bun.spawnSync(["git", "init", "-q", dir]);
	const p = { dir, u, log: join(dir, ".werk/log.jsonl") };
	if (init) run(p, ["init"]);
	return p;
}
export function werk(p: Proj, args: string[], extraEnv: Record<string, string> = {}) {
	const r = Bun.spawnSync([...entry, ...args], { cwd: p.dir, env: cleanEnv({ WERK_USER_DIR: p.u, ...extraEnv }), stdout: "pipe", stderr: "pipe" });
	const out = r.stdout.toString();
	const err = r.stderr.toString();
	return { code: r.exitCode as number, out, err, all: out + err };
}
export function run(p: Proj, args: string[], code = 0) {
	const r = werk(p, args);
	must(r.code === code, `setup: werk ${args.join(" ")} exits ${code}, got ${r.code}: ${r.all}`);
	return r;
}
export const show = (p: Proj, id: string) => werk(p, ["show", id]);
export const logLines = (p: Proj) => readFileSync(p.log, "utf8").split("\n").filter(Boolean);
export function ghost(p: Proj, id: string, parent?: string, extra: string[] = []) {
	run(p, ["add", id, "--title", `Title ${id}`, "--why", "because", "--body", `Body of ${id}`, ...(parent ? ["--parent", parent] : []), ...extra]);
}
export function real(p: Proj, id: string, parent?: string, extra: string[] = []) {
	ghost(p, id, parent, extra);
	run(p, ["accept", id, "--actor", "you"]);
}

// --- server helpers: this checkout's own `werk serve`, started in a scratch folder ---
import { chmodSync, writeFileSync } from "node:fs";
const COPIED = ["src", "scripts", "package.json", "bunfig.toml", "tsconfig.json", ".bun-version", "Makefile", "client"];
/** A git repository holding a copy of this checkout's source, so `werk serve` can run in it. */
export function repoDir(): string {
	const d = tmp();
	for (const n of COPIED) cpSync(join(root, n), join(d, n), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(d, "node_modules"));
	Bun.spawnSync(["git", "init", "-q", "-b", "main", d]);
	return d;
}
const cleanups: (() => void)[] = [];
process.on("exit", () => { for (const c of cleanups.splice(0)) try { c(); } catch {} });
const kids = (pid: number) => Bun.spawnSync(["pgrep", "-P", String(pid)]).stdout.toString().split("\n").filter(Boolean).map(Number);
const kill = (pid: number) => { try { process.kill(pid, "SIGKILL"); } catch {} };
export function opener(u: string) {
	const log = join(u, "opened.txt");
	const script = join(u, "opener.sh");
	writeFileSync(script, `#!/bin/sh\necho "$1" >> "${log}"\n`);
	chmodSync(script, 0o755);
	return { script, opened: () => { try { return readFileSync(log, "utf8").trim(); } catch { return ""; } } };
}
export type Served = { url: string; stop(): Promise<void> };
export async function serve(dir: string, u: string, extra: Record<string, string> = {}): Promise<Served> {
	let output = "";
	const parent = Bun.spawn(["bun", join(dir, "src/cli/werk.ts"), "serve", "--port", "0"], { cwd: dir, env: cleanEnv({ WERK_USER_DIR: u, ...extra }), stdout: "pipe", stderr: "pipe" });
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
	return { url: `http://127.0.0.1:${port}`, async stop() { parent.kill("SIGTERM"); await Promise.race([parent.exited, Bun.sleep(5000)]); kill_(); } };
}
export async function startAgain(dir: string, u: string, extra: Record<string, string> = {}) {
	const p = Bun.spawn(["bun", join(dir, "src/cli/werk.ts"), "serve", "--port", "0"], { cwd: dir, env: cleanEnv({ WERK_USER_DIR: u, ...extra }), stdout: "pipe", stderr: "pipe" });
	cleanups.push(() => { for (const k of kids(p.pid)) kill(k); kill(p.pid); });
	const code = await Promise.race([p.exited, Bun.sleep(30000).then(() => -1)]);
	const out = (await new Response(p.stdout).text()) + (await new Response(p.stderr).text());
	return { code, out };
}
export type Entry = { name: string; path: string; dev: boolean; status: string; address: string };
export async function projectList(url: string): Promise<Entry[]> {
	return (await (await fetch(`${url}/projects`)).json()) as Entry[];
}

// --- board and pipeline helpers ---
import { appendFileSync, mkdirSync, writeFileSync as writeF } from "node:fs";
import { boardLogPath } from "../src/board/log-file.ts";
import { foldPipelineLog } from "../src/pipelog/fold.ts";
export const boardPath = (p: Proj) => boardLogPath(p.log, { WERK_USER_DIR: p.u });
/** Writes board events the way the planning stage does; the product has no command for this yet. */
export function seedBoard(p: Proj, events: object[]) {
	const path = boardPath(p);
	mkdirSync(join(path, ".."), { recursive: true });
	appendFileSync(path, events.map((e) => JSON.stringify(e) + "\n").join(""));
}
export const planned = (id: string) => ({ type: "planned", id, title: `Ticket ${id}`, blockers: [], column: "ready" });
export function git(cwd: string, args: string[]) {
	const r = Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args], { cwd, env: cleanEnv(), stdout: "pipe", stderr: "pipe" });
	return { code: r.exitCode, out: r.stdout.toString().trim() };
}
/** A git repository with a main branch and one commit. */
export function targetRepo(): string {
	const d = tmp();
	git(d, ["init", "-q", "-b", "main"]);
	writeF(join(d, "f.txt"), "x");
	git(d, ["add", "."]);
	git(d, ["commit", "-q", "-m", "first"]);
	return d;
}
export function buildProject(): Proj {
	const p = project();
	git(p.dir, ["init", "-q", "-b", "main"]);
	seedBoard(p, [planned("app/01")]);
	run(p, ["target", targetRepo()]);
	return p;
}
export const build = (p: Proj) => werk(p, ["build", "app/01"]);
export const readPipeline = (p: Proj) => { try { return readFileSync(join(p.dir, ".werk/pipeline.jsonl"), "utf8"); } catch { return ""; } };
export const folded = (p: Proj) => foldPipelineLog(readPipeline(p));
