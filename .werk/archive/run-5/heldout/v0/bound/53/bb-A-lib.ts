// Helpers of the group A binders (steps 01.x and 02.x): a scratch copy of this checkout, a fake or logging `bun`, and make runs.
import { execFileSync } from "node:child_process";
import {
	chmodSync,
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");
export const tmp = (prefix = "werk-bbA-") =>
	realpathSync(mkdtempSync(join(tmpdir(), prefix)));

const failures: string[] = [];
export function check(ok: unknown, msg: string): boolean {
	if (!ok) {
		failures.push(msg);
		console.error(`FAIL: ${msg}`);
	}
	return !!ok;
}
export function finish(): never {
	if (failures.length > 0) {
		console.error(`${failures.length} check(s) failed`);
		process.exit(1);
	}
	console.log("ok");
	process.exit(0);
}

function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (
			v !== undefined &&
			!k.startsWith("GIT_") &&
			!k.startsWith("WERK_") &&
			k !== "BUN_OPTIONS" &&
			k !== "CI"
		)
			env[k] = v;
	}
	return { ...env, ...extra };
}

/** A fresh copy of the tracked files of this checkout, with its own copy of node_modules, in a new git repository. */
export function copyCheckout(): string {
	const dir = join(tmp(), "co");
	mkdirSync(dir, { recursive: true });
	const files = execFileSync("git", ["ls-files", "-z"], {
		cwd: root,
		encoding: "utf8",
	})
		.split("\0")
		.filter(Boolean);
	for (const f of files) {
		if (!existsSync(join(root, f))) continue;
		mkdirSync(dirname(join(dir, f)), { recursive: true });
		cpSync(join(root, f), join(dir, f));
	}
	const nm = realpathSync(join(root, "node_modules"));
	const cp = Bun.spawnSync(["cp", "-cpR", nm, join(dir, "node_modules")]);
	if (cp.exitCode !== 0)
		Bun.spawnSync(["cp", "-pR", nm, join(dir, "node_modules")]);
	for (const a of [["init", "-q", "-b", "main"], ["add", "-A"]])
		execFileSync("git", a, { cwd: dir, env: cleanEnv() });
	return dir;
}

export const realBun = Bun.which("bun") ?? "bun";

/** A folder with a `bun` script. It logs each call to `log`. With `version` set it answers `--version` with that text and does nothing else; without it, it passes the call on to the real Bun. */
export function bunShim(version?: string): { bin: string; log: string } {
	const bin = tmp("werk-shim-");
	const log = join(bin, "calls.log");
	const body = version
		? `#!/bin/sh\necho "$*" >> "${log}"\nif [ "$1" = "--version" ]; then echo "${version}"; exit 0; fi\necho "fake bun: not run" >&2\nexit 99\n`
		: `#!/bin/sh\necho "$*" >> "${log}"\nexec "${realBun}" "$@"\n`;
	writeFileSync(join(bin, "bun"), body);
	chmodSync(join(bin, "bun"), 0o755);
	return { bin, log };
}

export function calls(log: string): string[] {
	return existsSync(log)
		? readFileSync(log, "utf8").split("\n").filter(Boolean)
		: [];
}

export type Run = { code: number; out: string; err: string; timedOut: boolean };

export function run(
	cmd: string[],
	cwd: string,
	opts: { path?: string; timeout?: number; env?: Record<string, string> } = {},
): Run {
	const env = cleanEnv({ WERK_USER_DIR: tmp("werk-home-"), ...opts.env });
	if (opts.path) env.PATH = `${opts.path}:${env.PATH}`;
	const r = Bun.spawnSync(cmd, {
		cwd,
		env,
		stdout: "pipe",
		stderr: "pipe",
		timeout: opts.timeout ?? 600000,
	});
	return {
		code: r.exitCode ?? -1,
		out: r.stdout.toString(),
		err: r.stderr.toString(),
		timedOut: r.exitedDueToTimeout === true,
	};
}
export const make = (cwd: string, args: string[], path?: string, timeout?: number) =>
	run(["make", ...args], cwd, { path, timeout });
export const all = (r: Run) => r.out + r.err;

export function put(dir: string, path: string, text: string): void {
	mkdirSync(dirname(join(dir, path)), { recursive: true });
	writeFileSync(join(dir, path), text);
}

// ---- coverage projects ----
/** A scratch checkout whose list of pure files is `list` and whose files are `files` (the real list and the real sources stay, but only listed files are judged). */
export function coverProject(
	files: Record<string, string>,
	list: string[],
): string {
	const d = copyCheckout();
	for (const [p, c] of Object.entries(files)) put(d, p, c);
	put(d, "scripts/coverage/pure-files.txt", `${list.join("\n")}\n`);
	return d;
}
/** A pure file with ten lines of code in four branches. */
export const pure = (name: string) =>
	`export function ${name}(x: number): number {\n\tif (x === 1) {\n\t\treturn 1;\n\t}\n\tif (x === 2) {\n\t\treturn 2;\n\t}\n\tif (x === 3) {\n\t\treturn 3;\n\t}\n\treturn 0;\n}\n`;
export const fullTest = (name: string) =>
	`import { expect, test } from "bun:test";\nimport { ${name} } from "./${name}.ts";\ntest("all", () => {\n\texpect([${name}(1), ${name}(2), ${name}(3), ${name}(4)]).toEqual([1, 2, 3, 0]);\n});\n`;
/** Runs only the last line: low coverage. */
export const partTest = (name: string) =>
	`import { expect, test } from "bun:test";\nimport { ${name} } from "./${name}.ts";\ntest("part", () => {\n\texpect(${name}(4)).toBe(0);\n});\n`;
