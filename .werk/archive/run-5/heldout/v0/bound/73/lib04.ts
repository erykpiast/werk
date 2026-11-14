import { cpSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root } from "./lib.ts";

export { check } from "./lib.ts";

// A copy of this checkout's command line, so a test can drop verb modules into its verbs folder.
export function cli(): string {
	const d = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-cli-")));
	for (const f of ["src", "scripts", "bunfig.toml", "package.json", "tsconfig.json"]) {
		cpSync(join(root, f), join(d, f), { recursive: true });
	}
	symlinkSync(join(root, "node_modules"), join(d, "node_modules"));
	return d;
}

export function verb(d: string, file: string, body: string) {
	writeFileSync(
		join(d, "src/cli/verbs", file),
		`import { registerVerb } from "../registry.ts";\nimport { readFileSync, writeFileSync } from "node:fs";\n${body}\n`,
	);
}

export function project(content = ""): string {
	const p = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-proj-")));
	mkdirSync(join(p, ".werk"));
	writeFileSync(join(p, ".werk/log.jsonl"), content);
	return p;
}

export function werk(d: string, cwd: string, args: string[], entry = "src/cli/werk.ts") {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== "WERK_LOG") env[k] = v;
	const p = Bun.spawnSync(["bun", "--preload", join(d, "scripts/verbs-plugin.ts"), join(d, entry), ...args], {
		cwd,
		env,
		stdout: "pipe",
		stderr: "pipe",
		timeout: 60000,
	});
	return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
}

export const log = (p: string) => readFileSync(join(p, ".werk/log.jsonl"), "utf8");
