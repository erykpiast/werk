// Helpers of the coverage steps: a small scratch project that has only the coverage gate and the files a step needs.
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { root } from "./lib.ts";
import { run } from "./lib-A.ts";

/** `n` statements, each on its own line, inside a function that is called to run them all. */
export function pureSource(name: string, hit: number, miss: number): string {
	const lines: string[] = [];
	lines.push(`export function ${name}Hit(x: number): number {`);
	lines.push("\tlet v = x;");
	for (let i = 0; i < hit; i++) lines.push(`\tv += ${i + 1};`);
	lines.push("\treturn v;", "}");
	lines.push(`export function ${name}Miss(x: number): number {`);
	lines.push("\tlet v = x;");
	for (let i = 0; i < miss; i++) lines.push(`\tv *= ${i + 2};`);
	lines.push("\treturn v;", "}");
	return `${lines.join("\n")}\n`;
}
export const testOf = (name: string, callMiss: boolean) =>
	`import { expect, test } from "bun:test";\nimport { ${name}Hit${callMiss ? `, ${name}Miss` : ""} } from "./${name}.ts";\ntest("${name}", () => {\n\texpect(${name}Hit(0)).toBeGreaterThan(0);\n${callMiss ? `\texpect(${name}Miss(1)).toBeGreaterThan(0);\n` : ""}});\n`;

export function coverageProject(files: Record<string, string>, list: string[]): string {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-t2A02-")));
	for (const f of ["Makefile", "package.json", "bun.lock", ".bun-version", "bunfig.toml", "tsconfig.json", "biome.json"])
		cpSync(join(root, f), join(dir, f));
	for (const f of ["run.ts", "judge.ts", "lcov.ts"]) {
		mkdirSync(join(dir, "scripts/coverage"), { recursive: true });
		cpSync(join(root, "scripts/coverage", f), join(dir, "scripts/coverage", f));
	}
	cpSync(join(root, "scripts/verbs-plugin.ts"), join(dir, "scripts/verbs-plugin.ts"));
	mkdirSync(join(dir, "src/cli/verbs"), { recursive: true });
	for (const f of ["setup.ts", "support/env.ts", "support/globals.ts"]) {
		mkdirSync(dirname(join(dir, "tests", f)), { recursive: true });
		cpSync(join(root, "tests", f), join(dir, "tests", f));
	}
	cpSync(join(root, "tests/fake-agent"), join(dir, "tests/fake-agent"), { recursive: true });
	Bun.spawnSync(["cp", "-cR", realpathSync(join(root, "node_modules")), join(dir, "node_modules")]);
	Bun.spawnSync(["touch", join(dir, "node_modules/.install-stamp")]);
	for (const [p, c] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, p)), { recursive: true });
		writeFileSync(join(dir, p), c);
	}
	writeFileSync(join(dir, "scripts/coverage/pure-files.txt"), `${list.join("\n")}\n`);
	run(["git", "init", "-q", "-b", "main"], dir);
	return dir;
}
export const makeIn = (dir: string, target: string) => run(["make", target], dir);
export const lineOf = (out: string, file: string) => out.split("\n").find((l) => l.includes(file));
export const drop02 = (dir: string) => rmSync(dir, { recursive: true, force: true });
