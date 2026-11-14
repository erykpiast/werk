import { cpSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");

export function check(ok: boolean, msg: string) {
	if (!ok) {
		console.error("FAIL: " + msg);
		process.exit(1);
	}
}

const entry = ["bun", "--preload", join(root, "scripts/verbs-plugin.ts"), join(root, "src/cli/werk.ts")];

/** Runs this checkout's own command line in `cwd`; stdout and stderr joined. */
export function werk(cwd: string, args: string[]) {
	const p = Bun.spawnSync([...entry, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
	return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString(), stdout: p.stdout.toString(), stderr: p.stderr.toString() };
}

/** Copies the base project made by setup.sh into a fresh folder. */
export function project(): string {
	const base = process.env.WERK_BASE;
	check(!!base, "WERK_BASE is not set");
	const d = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-bd-")));
	cpSync(base as string, d, { recursive: true });
	return d;
}

export function addSeat(d: string, id = "seat-billing") {
	return werk(d, ["add", id, "--title", "Seat billing", "--why", "Because seats cost money", "--body", "Bill per seat monthly."]);
}
