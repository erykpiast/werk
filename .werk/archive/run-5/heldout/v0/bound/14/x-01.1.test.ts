import { expect, test } from "bun:test";
import { cpSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");

function scratch(): string {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-")));
	cpSync(root, dir, {
		recursive: true,
		filter: (src) =>
			src !== join(root, ".git") &&
			!src.startsWith(`${join(root, ".git")}/`) &&
			!src.startsWith(join(root, ".werk-heldout")),
	});
	return dir;
}

function make(args: string[], cwd: string) {
	const p = Bun.spawnSync(["make", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
	return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
}

test("make lists every task, make dev says no server exists", () => {
	const d = scratch();
	const help = make([], d);
	expect(help.code).toBe(0);
	const lines = help.out.split("\n").filter((l) => l.trim());
	const wanted: [string, RegExp][] = [
		["unit tests", /^\s*test\s+\S/],
		["tests with coverage", /^\s*test-coverage\s+\S/],
		["typecheck", /^\s*typecheck\s+\S/],
		["lint", /^\s*lint\s+\S/],
		["end to end", /^\s*e2e\s+\S/],
		["all checks", /^\s*check\s+\S/],
		["fix", /^\s*fix\s+\S/],
		["dev", /^\s*dev\s+\S/],
		["build of the executable", /^\s*build\s+\S/],
	];
	const missing = wanted.filter(([, re]) => !lines.some((l) => re.test(l))).map(([n]) => n);
	expect(missing, `help lacks: ${missing.join(", ")}\n${help.out}`).toEqual([]);
	const dev = make(["dev"], d);
	expect(dev.out).toMatch(/no server exists yet/i);
	expect(dev.out).not.toMatch(/listening|localhost|http:\/\//i);
});
