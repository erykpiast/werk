// Helpers of the amend-review steps: a project with decided cards, the fake agent as `claude`, a running server and the person's accept.
import { writeFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish, need, project, root, serve, serveEnv, type Project, type Serve } from "./hh-lib.ts";

const tokenOfHtml = (html: string) => html.match(/<meta name="werk-token" content="([^"]*)"/)?.[1];
export { check, finish, need, project };

export const FAKE_BIN = join(root, "tests/fake-agent/bin");
export const BODY = "One\n\nTwo";

/** A decided card with a body, depending on the listed cards. */
export function decidedWithBody(p: Project, id: string, body: string, links: { to: string; why: string }[] = [], title = `Title of ${id}`): void {
	need(p.werk("add", id, "--title", title, "--who", "me", "--body", body).code === 0, `add ${id}`);
	need(p.werk("accept", id, "--actor", "you").code === 0, `accept ${id}`);
	for (const l of links) need(p.werk("link", id, l.to, "--type", "depends_on", "--why", l.why).code === 0, `link ${id} ${l.to}`);
	need(p.werk("kill", id, "--form", "revisit").code === 0, `kill ${id}`);
	const s = p.werk("status", id, "decided");
	need(s.code === 0, `decide ${id}: ${s.all}`);
}

/** Stages a new body on a decided card: one block kept, one added. */
export function proposeBody(p: Project, id: string, olds: string[], extra: string): void {
	const ops = JSON.stringify([...olds.map((old) => ({ tag: "kept", old })), { tag: "new", new: extra }]);
	const r = p.werk("propose", id, "--ops", ops, "--sentence", "Count more");
	need(r.code === 0, `propose ${id}: ${r.all}`);
}

export type Step = Record<string, unknown>;

/** A script of the fake agent with one reply per launch of the role. */
export function script(p: Project, roles: Record<string, Step[][]>): string {
	const path = join(p.home, "fake-script.json");
	writeFileSync(path, JSON.stringify({ roles: Object.fromEntries(Object.entries(roles).map(([k, v]) => [k, { replies: v }])) }));
	return path;
}

export type Rec = { kind: string; role: string; launch: number; [k: string]: unknown };
export function records(scriptPath: string): Rec[] {
	const f = `${scriptPath}.launches.jsonl`;
	if (!existsSync(f)) return [];
	return readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

export async function until(ok: () => boolean, ms = 20000): Promise<boolean> {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		if (ok()) return true;
		await Bun.sleep(50);
	}
	return ok();
}

/** Starts the server of the project with the fake agent as the `claude` program. */
export async function serveWithFake(p: Project, scriptPath: string): Promise<Serve> {
	return serve(p.dir, serveEnv(p.home, { PATH: `${FAKE_BIN}:${process.env.PATH}`, WERK_FAKE_SCRIPT: scriptPath }));
}

/** The person accepts a pending change in the map: the page's request with the page's token. */
export async function acceptInMap(s: Serve, id: string): Promise<Response> {
	const token = tokenOfHtml(await (await fetch(`${s.url}/`)).text());
	const list = (await (await fetch(`${s.url}/projects`)).json()) as { name: string; address: string }[];
	const entry = list[0];
	need(entry && token, `the server lists the project and gives a page token: ${JSON.stringify(list)} ${token}`);
	return fetch(`${s.url}${entry?.address}api/accept`, {
		method: "POST",
		headers: { "content-type": "application/json", "x-werk-token": token as string },
		body: JSON.stringify({ id }),
	});
}
