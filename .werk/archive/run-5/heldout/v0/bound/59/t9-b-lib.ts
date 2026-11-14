// Helpers of the coverage-gate tests: a clone whose list of pure files holds only the files a test makes.
import { put, repoCopy } from "./t9-a-lib.ts";

/** A pure file of `n` functions of two lines each (declaration and body). */
export function pureSource(n: number, prefix = "f"): string {
	let s = "";
	for (let i = 1; i <= n; i++) s += `export function ${prefix}${i}(): number {\n\treturn ${i};\n}\n`;
	return s;
}
/** An own test that calls the first `calls` functions of `pureSource(n)`. */
export function testSource(file: string, calls: number, prefix = "f"): string {
	const names = Array.from({ length: calls }, (_, i) => `${prefix}${i + 1}`);
	return `import { expect, test } from "bun:test";\nimport { ${names.join(", ") || "type Unused"} } from "./${file}.ts";\n\ntest("runs", () => {\n${names.map((n) => `\texpect(${n}()).toBeGreaterThan(0);`).join("\n")}\n\texpect(1).toBe(1);\n});\n`;
}
export function gateCopy(list: string[]): string {
	const d = repoCopy();
	put(d, "scripts/coverage/pure-files.txt", `${list.join("\n")}\n`);
	return d;
}
