// Step 15.2: a project held by another live server is listed as locked and does not open.
import { cpSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = process.cwd();
const base = process.env.WERK_BASE;
if (!base) { console.error("FAIL: WERK_BASE is not set"); process.exit(1); }
const mk = () => realpathSync(mkdtempSync(join(tmpdir(), "werk-15.2-")));
const fail = (m: string): never => { console.error("FAIL: " + m); cleanup(); process.exit(1); };
const ok = (c: unknown, m: string) => { if (!c) fail(m); };
const env = (u: string) => {
	const e: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("WERK_") && !k.startsWith("GIT_")) e[k] = v;
	return { ...e, WERK_USER_DIR: u, BUN_OPTIONS: `--preload ${join(root, "scripts/verbs-plugin.ts")}` };
};
const procs: ReturnType<typeof Bun.spawn>[] = [];
function cleanup() {
	for (const p of procs) {
		for (const k of Bun.spawnSync(["pgrep", "-P", String(p.pid)]).stdout.toString().split("\n").filter(Boolean)) try { process.kill(Number(k), "SIGKILL"); } catch {}
		try { process.kill(p.pid, "SIGKILL"); } catch {}
	}
}
process.on("exit", cleanup);

async function serve(dir: string, u: string) {
	let out = "";
	const p = Bun.spawn(["bun", "--preload", join(root, "scripts/verbs-plugin.ts"), join(root, "src/cli/werk.ts"), "serve", "--port", "0"], { cwd: dir, env: env(u), stdout: "pipe", stderr: "pipe" });
	procs.push(p);
	const pump = async (s: ReadableStream<Uint8Array>) => { const d = new TextDecoder(); for await (const c of s) out += d.decode(c); };
	pump(p.stdout as ReadableStream<Uint8Array>); pump(p.stderr as ReadableStream<Uint8Array>);
	const end = Date.now() + 20000;
	while (Date.now() < end) {
		const m = out.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) return { port: Number(m[1]), url: `http://127.0.0.1:${m[1]}` };
		if (p.exitCode !== null) break;
		await Bun.sleep(50);
	}
	return fail("werk serve did not start: " + out);
}

const gamma = mk(), alpha = mk();
cpSync(base, gamma, { recursive: true });
cpSync(base, alpha, { recursive: true });
// A different live server holds the lock of gamma.
const other = await serve(gamma, mk());
// gamma is on my project list; I start werk in alpha.
const u = mk();
writeFileSync(join(u, "projects.json"), JSON.stringify([gamma]));
const s = await serve(alpha, u);
const list = (await (await fetch(`${s.url}/projects`)).json()) as any[];
const a = list.find((p) => p.path === alpha), g = list.find((p) => p.path === gamma);
ok(a?.status === "open", "alpha is open: " + JSON.stringify(list));
ok(g?.status === "locked", "gamma is locked: " + JSON.stringify(g));
const res = await fetch(`${s.url}${g.address}`);
const body = await res.text();
ok(res.status !== 200, "gamma does not open: " + res.status);
ok(body.includes(String(other.port)), "the answer shows the holder port " + other.port + ": " + body);
ok(typeof g.holder?.pid === "number" && body.includes(String(g.holder.pid)), "the answer shows the holder pid: " + body);
console.log("PASS 15.2");
cleanup();
