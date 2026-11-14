// Helpers of group A: a scratch clone of this checkout with its own copy of node_modules.
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { root } from "./lib.ts";

export type Out = { code: number; out: string };

export function run(cmd: string[], cwd: string, env: Record<string, string | undefined> = {}, stdin?: string): Out {
	const e: Record<string, string> = {};
	for (const [k, v] of Object.entries({ ...process.env, ...env })) if (v !== undefined) e[k] = v;
	const p = Bun.spawnSync(cmd, {
		cwd,
		env: e,
		stdout: "pipe",
		stderr: "pipe",
		stdin: stdin === undefined ? undefined : Buffer.from(stdin),
		timeout: 300000,
	});
	return { code: p.exitCode ?? -1, out: p.stdout.toString() + p.stderr.toString() };
}

/** A git clone of the tracked files of this checkout (working tree state) with a cloned node_modules. */
export function scratch(opts: { stamp?: boolean } = {}): string {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-t2A-")));
	const files = Bun.spawnSync(["git", "ls-files", "-z"], { cwd: root }).stdout.toString().split("\0").filter(Boolean);
	for (const f of files) {
		mkdirSync(dirname(join(dir, f)), { recursive: true });
		cpSync(join(root, f), join(dir, f));
	}
	const nm = realpathSync(join(root, "node_modules"));
	Bun.spawnSync(["cp", "-cR", nm, join(dir, "node_modules")]);
	if (opts.stamp !== false) Bun.spawnSync(["touch", join(dir, "node_modules/.install-stamp")]);
	run(["git", "init", "-q", "-b", "main"], dir);
	return dir;
}

export function drop(dir: string) {
	rmSync(dir, { recursive: true, force: true });
}
export { writeFileSync };
