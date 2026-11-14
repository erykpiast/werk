// Server helpers of group E: a project folder, a started server, the token, a changing request.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { git, repo, serve, serveEnv, tmp, tokenOf, type Serve } from "./bb-lib.ts";

export { check, finish, need, tokenOf, stopProc, runToEnd, serve, serveEnv, checkoutCopy, repo, tmp } from "./bb-lib.ts";

export type Started = { s: Serve; dir: string; home: string; other: string };

/** A fresh project (a git repository) and a server started in it. `other` is a second git folder for a changing request. */
export async function start(): Promise<Started> {
	const parent = tmp("werk-e-serve-");
	const dir = repo(parent, "proj");
	const other = repo(parent, "other");
	const home = tmp("werk-home-");
	mkdirSync(join(home, "x"), { recursive: true });
	const s = await serve(dir, serveEnv(home));
	return { s, dir, home, other };
}

export async function tokenFrom(s: Serve): Promise<string> {
	return tokenOf(await (await fetch(s.url)).text());
}

/** The changing request of the server: POST /projects with a folder in the body. */
export function change(s: Serve, folder: string, headers: Record<string, string> = {}): Promise<Response> {
	return fetch(`${s.url}/projects`, {
		method: "POST",
		headers: { "content-type": "application/json", ...headers },
		body: JSON.stringify({ path: folder }),
	});
}

export async function projectCount(s: Serve): Promise<number> {
	return ((await (await fetch(`${s.url}/projects`)).json()) as unknown[]).length;
}

export function childPids(pid: number | undefined): number[] {
	if (pid === undefined) return [];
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

export { git };
