// 15.5: dev mode lists the werk checkout first, never stores it, and refuses to remove it.
import { cpSync, existsSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { check, entry as _e, finish, git, need, project, projectName, readFileSync, root, serve, tmp, writeFileSync } from "./hf-lib.ts";

// A copy of this checkout's source is the "werk checkout": dev mode names the folder the source sits in.
const app = tmp("werk-hf-app-");
for (const n of ["src", "scripts", "package.json", "bunfig.toml", "tsconfig.json", ".bun-version"]) {
	if (existsSync(join(root, n))) cpSync(join(root, n), join(app, n), { recursive: true });
}
symlinkSync(join(root, "node_modules"), join(app, "node_modules"));
git(app, "init", "-q", "-b", "main");

const alpha = project("alpha");
const file = join(alpha.home, "projects.json");
writeFileSync(file, JSON.stringify([alpha.dir]));
const stored = readFileSync(file, "utf8");

type Entry = { name: string; path: string };
const list = async (url: string) => (await (await fetch(`${url}/projects`)).json()) as Entry[];
const startIn = async (cwd: string, extra: Record<string, string>) => {
	// This is the copy's own command line: its entry file and its plugin.
	const { spawn } = await import("node:child_process");
	void spawn;
	return serve(cwd, alpha.env, extra);
};

// serve() starts this checkout's entry; dev mode needs the copy's entry, so start it with the copy's path.
import { spawn, spawnSync } from "node:child_process";
import { cleanEnv } from "./hf-lib.ts";
async function startApp(cwd: string, extra: Record<string, string>) {
	const proc = spawn("bun", [join(app, "src/cli/werk.ts"), "serve", "--port", "0"], {
		cwd,
		env: cleanEnv({ ...alpha.env, BUN_OPTIONS: `--preload ${join(app, "scripts/verbs-plugin.ts")}`, WERK_OPEN: "true", ...extra }),
		stdio: ["ignore", "pipe", "pipe"],
	});
	let out = "";
	proc.stdout?.on("data", (c) => (out += c));
	proc.stderr?.on("data", (c) => (out += c));
	let port = 0;
	for (let i = 0; i < 600 && !port; i++) {
		port = Number(out.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/)?.[1] ?? 0);
		if (!port) await new Promise((r) => setTimeout(r, 50));
	}
	const stop = () => {
		const kill = (pid: number) => {
			for (const k of spawnSync("pgrep", ["-P", String(pid)], { encoding: "utf8" }).stdout.split("\n").filter(Boolean)) kill(Number(k));
			try {
				process.kill(pid, "SIGKILL");
			} catch {}
		};
		if (proc.pid) kill(proc.pid);
	};
	return { port, url: `http://127.0.0.1:${port}`, out: () => out, stop };
}
void startIn;

const s = await startApp(app, { WERK_DEV: "1" });
let s2: Awaited<ReturnType<typeof startApp>> | undefined;
try {
	need(s.port, `dev server did not start: ${s.out()}`);
	const l1 = await list(s.url);
	check(l1.length === 2, `two projects on the list: ${JSON.stringify(l1)}`);
	check(l1[0]?.path === app && l1[0]?.name === projectName(app), `the werk checkout is first with its plain folder name: ${JSON.stringify(l1[0])}`);
	check(l1[1]?.path === alpha.dir, `alpha is second: ${JSON.stringify(l1[1])}`);
	check(readFileSync(file, "utf8") === stored, "the stored project list file changed");

	// The person tries to remove the checkout: every removal request the server could take.
	const token = (await (await fetch(`${s.url}/`)).text()).match(/<meta name="werk-token" content="([^"]*)"/)?.[1] ?? "";
	const tries: string[] = [];
	let refused = false;
	for (const [method, path, body] of [
		["DELETE", "/projects", { path: app }],
		["DELETE", `/projects/${encodeURIComponent(projectName(app))}`, undefined],
		["POST", "/projects/remove", { path: app }],
	] as const) {
		const r = await fetch(s.url + path, { method, headers: { "x-werk-token": token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
		tries.push(`${method} ${path} -> ${r.status}`);
		if (r.status === 400 || r.status === 403 || r.status === 409 || r.status === 422) refused = true;
	}
	check(refused, `no removal request was refused (the server has no remove operation): ${tries.join(", ")}`);
	check((await list(s.url))[0]?.path === app, "the werk checkout stays first after the removal");
	s.stop();
	await new Promise((r) => setTimeout(r, 500));
	s2 = await startApp(alpha.dir, {});
	need(s2.port, `second server did not start: ${s2.out()}`);
	const l2 = await list(s2.url);
	check(!l2.some((e) => e.path === app), `the werk checkout is on the list outside dev mode: ${JSON.stringify(l2)}`);
} finally {
	s.stop();
	s2?.stop();
}
finish();
