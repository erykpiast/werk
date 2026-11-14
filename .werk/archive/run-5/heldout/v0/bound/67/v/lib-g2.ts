// Helpers of the 03/04/05 tests.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkoutCopy, cleanEnv, type Proj, project } from "./lib.ts";

export const tmpDir = () => realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-g2-")));

/** A checkout copy with extra verb modules (file name -> source) in its verbs folder. */
export function copyWithVerbs(mods: Record<string, string>): string {
	const dir = checkoutCopy();
	for (const [name, src] of Object.entries(mods)) writeFileSync(join(dir, "src/cli/verbs", name), src);
	return dir;
}

/** Runs the command line of the copy `app` (entry file name optional) in the project. */
export function werkIn(app: string, p: Proj, args: string[], entryFile = "werk.ts", cwd?: string) {
	const r = Bun.spawnSync(["bun", "--preload", join(app, "scripts/verbs-plugin.ts"), join(app, "src/cli", entryFile), ...args], {
		cwd: cwd ?? p.dir,
		env: cleanEnv({ WERK_USER_DIR: p.u }),
		stdout: "pipe",
		stderr: "pipe",
	});
	const out = r.stdout.toString();
	const err = r.stderr.toString();
	return { code: r.exitCode as number, out, err, all: out + err };
}

export { project };

/** Every file in `dir` except `script`, joined: the launch record the fake keeps beside the script. */
export function recordText(dir: string, script: string): string {
	return readdirSync(dir)
		.filter((f) => join(dir, f) !== script && statSync(join(dir, f)).isFile())
		.map((f) => readFileSync(join(dir, f), "utf8"))
		.join("\n");
}
export { mkdirSync, writeFileSync };
