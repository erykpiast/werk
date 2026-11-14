// Helpers of group B: a scratch copy of the checkout source that can take extra verb modules.
import { cpSync, mkdirSync, symlinkSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { root, tmp } from "./lib.ts";

export { check, finish, need, project, realCard, repo, tmp, werkIn } from "./lib.ts";

export function cleanEnv(extra: Record<string, string>): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v !== undefined && !k.startsWith("GIT_") && !k.startsWith("WERK_") && k !== "BUN_OPTIONS") env[k] = v;
	}
	return { ...env, ...extra };
}

/** A scratch copy of src, scripts and the config files; node_modules is a symlink. */
export function cli(): string {
	const d = tmp("werk-t2B-cli-");
	for (const f of ["src", "scripts", "bunfig.toml", "package.json", "tsconfig.json"]) {
		if (existsSync(join(root, f))) cpSync(join(root, f), join(d, f), { recursive: true });
	}
	symlinkSync(join(root, "node_modules"), join(d, "node_modules"));
	return d;
}

/** Adds a verb module to the verbs folder of the scratch copy. */
export function verb(d: string, file: string, body: string) {
	writeFileSync(
		join(d, "src/cli/verbs", file),
		`import { registerVerb } from "../registry.ts";\nimport { readMap } from "../../map/log-file.ts";\nimport { appendFileSync } from "node:fs";\n${body}\n`,
	);
}

export type R = { code: number; out: string; err: string; all: string };

/** Runs the scratch command line. `entry` may be another file name than werk.ts. */
export function run(d: string, cwd: string, args: string[], home: string, entry = "werk.ts"): R {
	const p = Bun.spawnSync(["bun", "--preload", join(d, "scripts/verbs-plugin.ts"), join(d, "src/cli", entry), ...args], {
		cwd,
		env: cleanEnv({ WERK_USER_DIR: home }),
		stdout: "pipe",
		stderr: "pipe",
		timeout: 60000,
	});
	const out = p.stdout.toString();
	const err = p.stderr.toString();
	return { code: p.exitCode ?? -1, out, err, all: out + err };
}

export const read = (f: string) => (existsSync(f) ? readFileSync(f, "utf8") : "");
export const lines = (s: string) => s.split("\n").filter(Boolean);
export { mkdirSync };

import type { Project } from "./lib.ts";
import { need } from "./lib.ts";
export const logLen = (p: Project) => p.map().split("\n").filter(Boolean).length;
export function must(p: Project, ...args: string[]) {
	const r = p.werk(...args);
	need(r.code === 0, `werk ${args.join(" ")} exits 0, got ${r.code}: ${r.out}${r.err}`);
	return r;
}
/** A real, decided card under what: who me, a kill criterion, accepted, then decided. */
export function decidedCard(p: Project, id: string) {
	must(p, "add", id, "--title", `Title of ${id}`, "--who", "me");
	must(p, "accept", id, "--actor", "you");
	must(p, "kill", id, "--form", "revisit");
	must(p, "status", id, "decided");
}
