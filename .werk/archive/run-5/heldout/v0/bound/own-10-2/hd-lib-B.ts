// Helpers of group B: a copy of the checkout (symlinked node_modules, no .git, no .werk-heldout) with its own git repository.
import { writeFileSync, mkdirSync, rmSync, cpSync, mkdtempSync, symlinkSync, readlinkSync, lstatSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");

export function copyCheckout(): string {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-hdB-")));
	const target = join(dir, "co");
	cpSync(root, target, {
		recursive: true,
		preserveTimestamps: true,
		filter: (src) => {
			const rel = src.slice(root.length + 1);
			return !(rel === ".git" || rel === ".werk-heldout" || rel.startsWith(".werk-heldout/") || rel === "node_modules" || rel === "test-results");
		},
	});
	symlinkSync(readlinkSync(join(root, "node_modules")), join(target, "node_modules"));
	for (const args of [["init", "-q", "-b", "main"], ["config", "user.email", "t@e.com"], ["config", "user.name", "t"]])
		Bun.spawnSync(["git", ...args], { cwd: target });
	Bun.spawnSync(["git", "add", "-A"], { cwd: target });
	Bun.spawnSync(["git", "commit", "-q", "-m", "x"], { cwd: target });
	return target;
}

export function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env))
		if (v !== undefined && !k.startsWith("GIT_") && !k.startsWith("WERK_") && k !== "BUN_OPTIONS") env[k] = v;
	return { ...env, ...extra };
}

export function make(co: string, target: string) {
	const r = Bun.spawnSync(["make", target], { cwd: co, env: cleanEnv(), stdout: "pipe", stderr: "pipe", timeout: 540000 });
	const out = r.stdout.toString() + r.stderr.toString();
	return { code: r.exitCode ?? -1, out };
}

export function setList(co: string, files: string[]) {
	writeFileSync(join(co,"scripts/coverage/pure-files.txt"), `${files.join("\n")}\n`);
}

/** A pure file with n one-statement functions f0..f(n-1). Own test calls the first k of them. */
export function plant(co: string, rel: string, n: number, k: number | null) {
	const file = join(co, rel);
	mkdirSync(join(file, ".."), { recursive: true });
	let src = "";
	for (let i = 0; i < n; i++) src += `export function f${i}(x: number): number {\n\treturn x + ${i};\n}\n`;
	writeFileSync(file, src);
	if (k !== null) {
		const names = Array.from({ length: k }, (_, i) => `f${i}`);
		writeFileSync(
			file.replace(/\.ts$/, ".test.ts"),
			`import { test } from "bun:test";\nimport { ${names.join(", ")} } from "./${rel.split("/").pop()}";\ntest("own", () => { ${names.map((f) => `${f}(1);`).join(" ")} });\n`,
		);
	}
}

export const lineOf = (out: string, file: string) => out.split("\n").find((l) => l.includes(file) && /^(ok|FAIL)/.test(l.trim())) ?? "";
export const pct = (line: string) => Number(line.match(/(\d+(?:\.\d+)?)%/)?.[1] ?? NaN);
export { rmSync };

// ---- group 03: the fake agent, started by its plain name in the cleaned test environment ----
export type AgentRun = { code: number | null; out: string; err: string; lines: string[] };
export function launchAgent(cwd: string, scriptPath: string | undefined, role: string | undefined, args: string[] = ["--print"]): AgentRun {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
	delete env.WERK_FAKE_SCRIPT;
	delete env.WERK_AGENT_ROLE;
	if (scriptPath !== undefined) env.WERK_FAKE_SCRIPT = scriptPath;
	if (role !== undefined) env.WERK_AGENT_ROLE = role;
	const r = Bun.spawnSync(["claude", ...args], {
		cwd,
		env,
		stdin: Buffer.from(`${JSON.stringify({ type: "user", message: { role: "user", content: "go" } })}\n`),
		stdout: "pipe",
		stderr: "pipe",
	});
	const out = r.stdout.toString();
	return { code: r.exitCode, out, err: r.stderr.toString(), lines: out.split("\n").filter(Boolean) };
}
export function readLaunches(scriptPath: string): { kind: string; role: string; launch: number; args?: string[] }[] {
	const p = `${scriptPath}.launches.jsonl`;
	try {
		return require("node:fs").readFileSync(p, "utf8").split("\n").filter(Boolean).map((l: string) => JSON.parse(l));
	} catch {
		return [];
	}
}
