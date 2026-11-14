// Helpers for the this batch of steps: copy $WERK_BASE, run this checkout's own command line.
import { cpSync, existsSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const entry = join(root, "server/werk.ts");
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

export function project() {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(join(base, ".git"))) {
		console.error("FAIL: WERK_BASE is not a base project");
		process.exit(1);
	}
	const dir = join(realpathSync(mkdtempSync(join(tmpdir(), "zb-"))), "proj");
	cpSync(base, dir, { recursive: true });
	const werk = (...args: string[]) => {
		const r = Bun.spawnSync(["bun", entry, ...args], { cwd: dir, stdout: "pipe", stderr: "pipe", timeout: 60000 });
		const out = r.stdout.toString() + r.stderr.toString();
		return { code: r.exitCode ?? -1, all: out };
	};
	const run = (label: string, ...args: string[]) => {
		const r = werk(...args);
		need(r.code === 0, `${label}: werk ${args.join(" ")} -> exit ${r.code}: ${r.all.trim()}`);
		return r;
	};
	const card = (id: string, extra: string[] = []) => {
		run(`add ${id}`, "add", id, "--title", `Title of ${id}`, ...extra);
		run(`accept ${id}`, "accept", id, "--actor", "you");
	};
	// A decided card: who decides me, a kill criterion, then the status verb.
	const decided = (id: string, extra: string[] = []) => {
		card(id, ["--who", "me", ...extra]);
		run(`kill ${id}`, "kill", id, "--form", "revisit");
		run(`decide ${id}`, "status", id, "decided");
	};
	return { dir, werk, run, card, decided, show: (id: string) => werk("show", id).all };
}
