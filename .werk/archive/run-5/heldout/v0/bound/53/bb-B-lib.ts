// Helpers of the bb-B tests (group B).
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Script } from "../tests/fake-agent/agent";
import { launchEnv, writeScript } from "../tests/support/fake-script";

export const message = (text: string) =>
	`${JSON.stringify({ type: "user", message: { role: "user", content: text } })}\n`;

/** Starts the agent by its plain name "claude" in a start folder inside `dir`. */
export function launchIn(
	dir: string,
	scriptPath: string,
	role: string,
	args: string[] = ["--print"],
) {
	const cwd = join(dir, "start");
	mkdirSync(cwd, { recursive: true });
	const run = Bun.spawnSync(["claude", ...args], {
		cwd,
		env: launchEnv(scriptPath, role),
		stdin: Buffer.from(message("go")),
		stdout: "pipe",
		stderr: "pipe",
	});
	return {
		code: run.exitCode,
		out: run.stdout.toString(),
		err: run.stderr.toString(),
		cwd,
	};
}
export { writeScript };
export type { Script };

// ---- v0/04: a copy of the checkout whose verbs folder the test controls ----
import { execFileSync } from "node:child_process";
import {
	cpSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");
const failures: string[] = [];
export function check(ok: unknown, msg: string): boolean {
	if (!ok) {
		failures.push(msg);
		console.error(`FAIL: ${msg}`);
	}
	return !!ok;
}
export function finish(): never {
	if (failures.length > 0) process.exit(1);
	console.log("ok");
	process.exit(0);
}
const cleanEnv = (extra: Record<string, string> = {}) => {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env))
		if (v !== undefined && !/^(GIT_|WERK_)/.test(k) && k !== "BUN_OPTIONS") env[k] = v;
	return { ...env, ...extra };
};

/** Copies the checkout (tracked files, node_modules linked) to a mktemp folder and git-inits it. */
export function copyOfCheckout(keep: string[] | null): string {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "bb-co-")));
	const files = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" })
		.split("\n")
		.filter(Boolean);
	for (const f of files) {
		if (f.startsWith(".werk-heldout/")) continue;
		try {
			cpSync(join(root, f), join(dir, f), { recursive: true });
		} catch {}
	}
	Bun.spawnSync(["ln", "-s", join(root, "node_modules"), join(dir, "node_modules")]);
	execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir, env: cleanEnv() });
	if (keep) {
		const vdir = join(dir, "src/cli/verbs");
		for (const f of readdirSync(vdir)) if (!keep.includes(f)) rmSync(join(vdir, f), { recursive: true, force: true });
	}
	return dir;
}

/** Writes a verb module into the copy. `body` runs after the registry import. */
export function addVerb(dir: string, file: string, body: string): void {
	writeFileSync(
		join(dir, "src/cli/verbs", file),
		`import { readFileSync, writeFileSync, appendFileSync } from "node:fs";\nimport { registerVerb } from "../registry.ts";\n${body}\n`,
	);
}

/** A project folder: a copy of $WERK_BASE (git repository with an initialised map). */
export function baseProject(): string {
	const base = process.env.WERK_BASE;
	if (!base) {
		console.error("FAIL: WERK_BASE is not set");
		process.exit(1);
	}
	const dir = join(realpathSync(mkdtempSync(join(tmpdir(), "bb-pr-"))), "proj");
	cpSync(base, dir, { recursive: true });
	return dir;
}
export const logOf = (proj: string) => readFileSync(join(proj, ".werk/log.jsonl"), "utf8");

export type R = { code: number; out: string; err: string; all: string };
/** Runs the copy's command line from `cwd`. `entry` is relative to the copy. */
export function run(copy: string, cwd: string, args: string[], entry = "src/cli/werk.ts"): R {
	const r = Bun.spawnSync(
		["bun", "--preload", join(copy, "scripts/verbs-plugin.ts"), join(copy, entry), ...args],
		{ cwd, env: cleanEnv({ WERK_USER_DIR: join(cwd, ".nohome-bb") }), stdout: "pipe", stderr: "pipe", timeout: 60000 },
	);
	const out = r.stdout.toString();
	const err = r.stderr.toString();
	return { code: r.exitCode ?? -1, out, err, all: out + err };
}
export function cleanup(...dirs: string[]) {
	for (const d of dirs) rmSync(d, { recursive: true, force: true });
}
