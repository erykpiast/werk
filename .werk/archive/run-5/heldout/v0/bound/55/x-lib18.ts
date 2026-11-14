import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(process.cwd());

/** Makes a scratch project and starts this checkout's own `werk serve` in it. Throws when the verb is missing. */
export async function serveScratch() {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-")));
	execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
	const proc = spawn(
		"bun",
		["--preload", join(root, "scripts/verbs-plugin.ts"), join(root, "src/cli/werk.ts"), "serve"],
		{ cwd: dir },
	);
	let log = "";
	proc.stdout.on("data", (c) => { log += c; });
	proc.stderr.on("data", (c) => { log += c; });
	await new Promise((r) => setTimeout(r, 3000));
	if (proc.exitCode !== null) throw new Error(`werk serve exited ${proc.exitCode}: ${log}`);
	return { dir, proc };
}
