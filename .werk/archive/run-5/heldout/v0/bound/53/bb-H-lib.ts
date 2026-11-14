export * from "./bb-lib.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { real, type Result } from "./bb-lib.ts";
export const cr = (p: { werk(...a: string[]): Result }, ...a: string[]) => p.werk("change-request", ...a);
export const both = (r: Result) => r.out + r.err;
export function subfolder(repoDir: string, name: string): string {
	const d = join(repoDir, name);
	mkdirSync(d, { recursive: true });
	return real(d);
}
export function gitq(cwd: string, ...a: string[]) {
	execFileSync("git", a, { cwd, stdio: "ignore" });
}
