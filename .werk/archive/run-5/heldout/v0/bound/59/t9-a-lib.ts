// Helpers of group A tests: a scratch clone of this checkout.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanEnv, root, tmp } from "./t9-lib.ts";

const TRACKED = [
	".bun-version", ".gitignore", ".claude", "AGENTS.md", "CLAUDE.md", "Makefile", "README.md", "biome.json",
	"bun.lock", "bunfig.toml", "package.json", "playwright.config.ts", "tsconfig.json", "client", "scripts", "src", "tests",
];

/** A scratch clone: the checkout's files (times kept, so the install stamp stays valid), its own git repository. */
export function repoCopy(): string {
	const dir = tmp();
	for (const f of [...TRACKED, "node_modules"]) {
		const r = Bun.spawnSync(["cp", "-cRp", join(root, f), join(dir, f)]);
		if (r.exitCode !== 0) Bun.spawnSync(["cp", "-Rp", join(root, f), join(dir, f)]);
	}
	Bun.spawnSync(["git", "init", "-q", "-b", "main", dir]);
	return dir;
}

export function sh(cmd: string[], cwd: string, env: Record<string, string> = {}, timeoutMs = 280000) {
	const r = Bun.spawnSync(cmd, { cwd, env: cleanEnv(env), stdout: "pipe", stderr: "pipe", timeout: timeoutMs });
	const out = r.stdout.toString() + r.stderr.toString();
	return { code: r.exitCode as number, out };
}

export function put(dir: string, path: string, text: string) {
	const full = join(dir, path);
	mkdirSync(join(full, ".."), { recursive: true });
	writeFileSync(full, text);
}
