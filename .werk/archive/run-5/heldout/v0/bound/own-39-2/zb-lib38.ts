// Helpers of the reviewer steps: a project, the fake agent as `claude`, the person's accept.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { check, finish, need, project } from "./zb-lib.ts";
export { check, finish, need, project };
const root = resolve(import.meta.dir, "..");
export const FAKE_BIN = join(root, "test/fake-agent/bin");
export type Rec = { kind: string; role: string; [k: string]: unknown };

export function setup(p: ReturnType<typeof project>) {
	// Q "We charge per seat" and D "Invoices show the seat count", D depends on Q; both decided.
	p.run("add Q", "add", "Q", "--title", "We charge per seat", "--who", "me", "--parent", "what", "--body", "One\n\nTwo");
	p.run("accept Q", "accept", "Q", "--actor", "you");
	p.run("add D", "add", "D", "--title", "Invoices show the seat count", "--who", "me", "--parent", "what", "--body", "Dep");
	p.run("accept D", "accept", "D", "--actor", "you");
	p.run("link", "link", "D", "Q", "--type", "depends_on", "--why", "D takes the seat price");
	for (const id of ["Q", "D"]) {
		p.run(`kill ${id}`, "kill", id, "--form", "revisit");
		p.run(`decide ${id}`, "status", id, "decided");
	}
}
export const proposeBody = (p: ReturnType<typeof project>) =>
	p.run("propose Q", "propose", "Q", "--why", "Count more", "--ops", JSON.stringify([
		{ tag: "elaborated", old: "One", new: "One" },
		{ tag: "elaborated", old: "Two", new: "Two, and three" },
	]));

/** Writes a script with one reviewer reply and returns its path. */
export function script(p: ReturnType<typeof project>): string {
	const path = join(p.dir, "..", "fake-script.json");
	writeFileSync(path, JSON.stringify({ roles: { reviewer: { replies: [[{ event: { type: "result", subtype: "success", result: "done" } }]] } } }));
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
/** The person's accept at the command line, with the fake agent first on the PATH. */
export function acceptWithFake(p: ReturnType<typeof project>, id: string, scriptPath: string) {
	const r = Bun.spawnSync(["bun", join(root, "server/werk.ts"), "accept", id, "--actor", "you"], {
		cwd: p.dir,
		env: { ...process.env, PATH: `${FAKE_BIN}:${process.env.PATH}`, WERK_FAKE_AGENT_SCRIPT: scriptPath },
		stdout: "pipe",
		stderr: "pipe",
	});
	return { code: r.exitCode ?? -1, all: r.stdout.toString() + r.stderr.toString() };
}
