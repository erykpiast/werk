import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkoutCopy, repo, serve, serveEnv, tmp, type Serve } from "./lib.ts";

/** A copy of the checkout with test routes (answer, throw, change) added in a new module and put on the live server. */
export function copyWithTestRoutes(): { dir: string; entry: string } {
	const c = checkoutCopy();
	writeFileSync(
		join(c.dir, "src/server/test-routes.ts"),
		`import type { Route } from "./handler.ts";
export let state = 0;
export const testRoutes: Route[] = [
	{ method: "GET", path: "/test/answer", handle: () => new Response("answer-one:" + process.pid) },
	{ method: "POST", path: "/test/throw", handle: () => { throw new Error("boom"); } },
	{ method: "POST", path: "/test/change", handle: () => { state++; return new Response("changed " + state); } },
	{ method: "GET", path: "/test/state", handle: () => new Response(String(state)) },
];
`,
	);
	const live = join(c.dir, "src/server/live.ts");
	let t = readFileSync(live, "utf8");
	t = t.replace('import { pageRoute } from "./page.ts";', 'import { pageRoute } from "./page.ts";\nimport { testRoutes } from "./test-routes.ts";');
	t = t.replace("routes: [pageRoute(live.token), ...extra]", "routes: [pageRoute(live.token), ...testRoutes, ...extra]");
	if (!t.includes("testRoutes, ...extra")) throw new Error("could not inject test routes");
	writeFileSync(live, t);
	return c;
}

export async function startServer(entryFile: string, opts: { home?: string; extra?: Record<string, string> } = {}): Promise<{ s: Serve; proj: string; home: string }> {
	const proj = repo(tmp("werk-e14-"), "proj");
	const home = opts.home ?? tmp("werk-e14home-");
	const s = await serve(proj, serveEnv(home, opts.extra), { entryFile });
	return { s, proj, home };
}

export async function token(url: string): Promise<string> {
	const html = await (await fetch(`${url}/`)).text();
	return html.match(/<meta name="werk-token" content="([^"]*)"/)?.[1] ?? "";
}

export const kidsOf = (pid: number): number[] =>
	Bun.spawnSync(["pgrep", "-P", String(pid)]).stdout.toString().split("\n").filter(Boolean).map(Number);
export const alive = (p: number) => { try { process.kill(p, 0); return true; } catch { return false; } };
