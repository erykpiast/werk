import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { run, scratch } from "./lib.ts";

export function project(files: Record<string, string>, list: string[]) {
	const d = scratch();
	rmSync(join(d, "scripts/coverage/pure-files.txt"));
	for (const [p, c] of Object.entries(files)) {
		mkdirSync(dirname(join(d, p)), { recursive: true });
		writeFileSync(join(d, p), c);
	}
	writeFileSync(join(d, "scripts/coverage/pure-files.txt"), `${list.join("\n")}\n`);
	return d;
}
export const make = (d: string, t: string) => run(["make", t], d);
// 10 statements on separate lines; the test calls `n` of them via branches
export const pure = (name: string) =>
	`export function ${name}(x: number): number {\n\tif (x === 1) {\n\t\treturn 1;\n\t}\n\tif (x === 2) {\n\t\treturn 2;\n\t}\n\tif (x === 3) {\n\t\treturn 3;\n\t}\n\treturn 0;\n}\n`;
export const fullTest = (name: string) =>
	`import { expect, test } from "bun:test";\nimport { ${name} } from "./${name}.ts";\ntest("all", () => {\n\texpect([${name}(1), ${name}(2), ${name}(3), ${name}(4)]).toEqual([1, 2, 3, 0]);\n});\n`;
export const partTest = (name: string) =>
	`import { expect, test } from "bun:test";\nimport { ${name} } from "./${name}.ts";\ntest("part", () => {\n\texpect(${name}(4)).toBe(0);\n});\n`;
export function fail(m: string): never {
	console.error("FAIL: " + m);
	process.exit(1);
}
