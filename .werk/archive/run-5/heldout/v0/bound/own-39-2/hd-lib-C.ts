// Helpers of group C: a copy of the checkout (no .git, no .werk-heldout) where a test may add verb modules.
import { cpSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { cleanEnv, git, root, tmp } from "./hd-lib.ts";

export function copyOfCheckout(): string {
	const d = join(tmp("werk-copy-"), "co");
	mkdirSync(d);
	for (const f of ["src", "scripts", "package.json", "bunfig.toml", "tsconfig.json", "tests"]) {
		try {
			cpSync(join(root, f), join(d, f), { recursive: true });
		} catch {}
	}
	return d;
}
export type Out = { code: number; out: string; err: string; all: string };
export function run(co: string, cwd: string, args: string[], entryRel = "src/cli/werk.ts", env: Record<string, string> = {}): Out {
	const r = Bun.spawnSync(["bun", "--preload", join(co, "scripts/verbs-plugin.ts"), join(co, entryRel), ...args], {
		cwd,
		env: cleanEnv({ WERK_USER_DIR: tmp("werk-home-"), ...env }),
		stdout: "pipe",
		stderr: "pipe",
		timeout: 60000,
	});
	const out = r.stdout.toString(), err = r.stderr.toString();
	return { code: r.exitCode ?? -1, out, err, all: out + err };
}
/** A git project folder with the map made by the copy's own `werk init`. */
export function project(co: string): string {
	const p = join(tmp("werk-proj-"), "proj");
	mkdirSync(p);
	git(p, "init", "-q", "-b", "main");
	const r = run(co, p, ["init"]);
	if (r.code !== 0) throw new Error("init failed: " + r.all);
	return p;
}
export function addVerb(co: string, file: string, body: string) {
	writeFileSync(join(co, "src/cli/verbs", file), `import { readFileSync, writeFileSync } from "node:fs";\nimport { registerVerb } from "../registry.ts";\n${body}\n`);
}
export function onlyVerbs(co: string, keep: string[]) {
	const dir = join(co, "src/cli/verbs");
	for (const f of readdirSync(dir)) if (!keep.includes(f)) rmSync(join(dir, f), { recursive: true, force: true });
}
export const logOf = (p: string) => readFileSync(join(p, ".werk/log.jsonl"), "utf8");
