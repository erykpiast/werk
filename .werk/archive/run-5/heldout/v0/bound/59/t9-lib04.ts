// A copy of this checkout's command line, so a test can change its verbs folder.
import { cpSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanEnv, root, tmp } from "./t9-lib.ts";

export function cliCopy(keepRealVerbs = false): string {
	const d = tmp();
	for (const f of ["src", "scripts", "bunfig.toml", "package.json", "tsconfig.json"]) cpSync(join(root, f), join(d, f), { recursive: true });
	symlinkSync(join(root, "node_modules"), join(d, "node_modules"));
	if (!keepRealVerbs) {
		const vd = join(d, "src/cli/verbs");
		for (const f of readdirSync(vd)) rmSync(join(vd, f), { recursive: true, force: true });
	}
	return d;
}

export function addVerb(d: string, file: string, body: string): void {
	writeFileSync(join(d, "src/cli/verbs", file), `import { registerVerb } from "../registry.ts";\nimport { appendFileSync } from "node:fs";\n${body}\n`);
}

export function runCli(d: string, cwd: string, args: string[], entry = "src/cli/werk.ts", env: Record<string, string> = {}) {
	const r = Bun.spawnSync(["bun", "--preload", join(d, "scripts/verbs-plugin.ts"), join(d, entry), ...args], {
		cwd,
		env: cleanEnv(env),
		stdout: "pipe",
		stderr: "pipe",
	});
	const out = r.stdout.toString();
	const err = r.stderr.toString();
	return { code: r.exitCode as number, out, err, all: out + err };
}
