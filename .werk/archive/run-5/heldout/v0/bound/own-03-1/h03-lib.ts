// Helpers for the v0/03 steps. Every test runs under `bun test` from the checkout root, so the preload
// of bunfig.toml gives it the cleaned environment. HELDOUT_BASE carries the path of $WERK_BASE, because the
// preload removes every WERK_ setting.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, existsSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function projectCopy(): string {
	const base = process.env.HELDOUT_BASE;
	if (!base) throw new Error("HELDOUT_BASE is not set: run this test with HELDOUT_BASE=$WERK_BASE");
	const root = realpathSync(mkdtempSync(join(tmpdir(), "heldout03-")));
	const dir = join(root, "project");
	cpSync(base, dir, { recursive: true });
	return dir;
}

export function writeScript(dir: string, roles: unknown): string {
	const path = join(dir, "script.json");
	writeFileSync(path, JSON.stringify({ roles }));
	return path;
}

export type Launch = { code: number; out: string; err: string };

/** Starts the agent by its plain name, as a person's shell would: the name "claude" is looked up on the path. */
export async function launch(
	cwd: string,
	extraEnv: Record<string, string | undefined>,
	args: string[] = [],
): Promise<Launch> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries({ ...process.env, ...extraEnv })) if (v !== undefined) env[k] = v;
	const proc = Bun.spawn(["claude", ...args], { cwd, env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
	proc.stdin.write(`${JSON.stringify({ type: "user", message: { role: "user", content: "go" } })}\n`);
	await proc.stdin.end();
	const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	return { code: await proc.exited, out, err };
}

export function records(script: string): { kind: string; role: string; launch: number; args: string[] }[] {
	const file = `${script}.record.jsonl`;
	if (!existsSync(file)) return [];
	return readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

export { existsSync, mkdirSync, readFileSync, writeFileSync };
