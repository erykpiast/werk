import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");

export function tmp(): string {
	return realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-y-")));
}

export function fail(msg: string): never {
	console.error("FAIL: " + msg);
	process.exit(1);
}

export function check(ok: boolean, msg: string) {
	if (!ok) fail(msg);
}

const entry = [
	"bun",
	"--preload",
	join(root, "scripts/verbs-plugin.ts"),
	join(root, "src/cli/werk.ts"),
];

/** Runs this checkout's own command line in `cwd`. `merged` interleaves stderr into stdout in order. */
export function werk(cwd: string, args: string[], merged = false) {
	if (merged) {
		const q = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
		const p = Bun.spawnSync(["sh", "-c", `${[...entry, ...args].map(q).join(" ")} 2>&1`], {
			cwd,
			stdout: "pipe",
			stderr: "pipe",
		});
		return { code: p.exitCode, out: p.stdout.toString() };
	}
	const p = Bun.spawnSync([...entry, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
	return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
}

export function project(): string {
	const d = tmp();
	Bun.spawnSync(["git", "init", "-q", d]);
	const r = werk(d, ["init"]);
	check(r.code === 0, "werk init failed: " + r.out);
	return d;
}

export function addSeat(d: string, id = "seat-billing") {
	return werk(d, ["add", id, "--title", "Seat billing", "--why", "Because seats cost money", "--body", "Bill per seat monthly."]);
}
