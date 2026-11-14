import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fail, root, tmp } from "./y-lib.ts";

/** A copy of the source with a test route added to the page module, and a scratch project. */
export function copyWithTestRoutes(extra = ""): { app: string; proj: string } {
	const app = tmp();
	for (const n of ["src", "scripts", "package.json", "bunfig.toml", "tsconfig.json", ".bun-version"])
		cpSync(join(root, n), join(app, n), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(app, "node_modules"));
	Bun.spawnSync(["git", "init", "-q", app]);
	const page = join(app, "src/server/page.ts");
	let src = readFileSync(page, "utf8");
	src += `
export let testState = 0;
export const testRoutes: Route[] = [
	{ method: "POST", path: "/test/change", handle: () => { testState++; return new Response("changed " + testState); } },
	{ method: "GET", path: "/test/state", handle: () => new Response(String(testState)) },
	{ method: "POST", path: "/test/throw", handle: () => { throw new Error("boom"); } },
	{ method: "GET", path: "/test/answer", handle: () => new Response("answer-one:" + process.pid) },
];
${extra}
`;
	writeFileSync(page, src);
	// Put the test routes on the server through the live module's options.
	const live = join(app, "src/server/live.ts");
	let l = readFileSync(live, "utf8");
	l = l.replace('import { pageRoute } from "./page.ts";', 'import { pageRoute, testRoutes } from "./page.ts";');
	l = l.replace("...(options.routes ?? [])]", "...testRoutes, ...(options.routes ?? [])]");
	writeFileSync(live, l);
	const proj = tmp();
	mkdirSync(proj, { recursive: true });
	Bun.spawnSync(["git", "init", "-q", proj]);
	return { app, proj };
}

export type Served = { parent: ReturnType<typeof Bun.spawn>; url: string; port: number; out: () => string; cleanup(): void; childPids(): number[] };

export async function serve(app: string, proj: string): Promise<Served> {
	let output = "";
	const parent = Bun.spawn(["bun", join(app, "src/cli/werk.ts"), "serve", "--port", "0"], {
		cwd: app,
		env: { ...process.env, WERK_LOG: join(proj, ".werk/log.jsonl") },
		stdout: "pipe",
		stderr: "pipe",
	});
	const pump = async (s: ReadableStream<Uint8Array>) => {
		const dec = new TextDecoder();
		for await (const c of s) output += dec.decode(c);
	};
	pump(parent.stdout as ReadableStream<Uint8Array>);
	pump(parent.stderr as ReadableStream<Uint8Array>);
	const end = Date.now() + 15000;
	let port = 0;
	while (Date.now() < end) {
		const m = output.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) { port = Number(m[1]); break; }
		await Bun.sleep(50);
	}
	if (!port) fail("werk serve did not start: " + output);
	const childPids = () =>
		Bun.spawnSync(["pgrep", "-P", String(parent.pid)]).stdout.toString().split("\n").filter(Boolean).map(Number);
	const cleanup = () => {
		for (const p of childPids()) try { process.kill(p, "SIGKILL"); } catch {}
		try { process.kill(parent.pid, "SIGKILL"); } catch {}
		rmSync(app, { recursive: true, force: true });
	};
	return { parent, url: `http://127.0.0.1:${port}`, port, out: () => output, cleanup, childPids };
}

export async function tokenOf(url: string): Promise<string> {
	const html = await (await fetch(url)).text();
	const t = html.match(/<meta name="werk-token" content="([^"]+)"/)?.[1];
	if (!t) fail("no token in the page: " + html);
	return t;
}
