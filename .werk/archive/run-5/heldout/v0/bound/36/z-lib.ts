import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");
const entry = ["bun", "--preload", join(root, "scripts/verbs-plugin.ts"), join(root, "src/cli/werk.ts")];

export function tmp(): string {
	return realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-z-")));
}

export function check(ok: boolean, msg: string) {
	if (!ok) {
		console.error("FAIL: " + msg);
		process.exit(1);
	}
}

/** Runs this checkout's own command line in `cwd`; stdout and stderr are joined. */
export function werk(cwd: string, args: string[]) {
	const p = Bun.spawnSync([...entry, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
	return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
}

export function project(): string {
	const d = tmp();
	Bun.spawnSync(["git", "init", "-q", d]);
	const r = werk(d, ["init"]);
	check(r.code === 0, "werk init: " + r.out);
	return d;
}

export const logLines = (d: string) => readFileSync(join(d, ".werk/log.jsonl"), "utf8").trim().split("\n");

export function must(d: string, args: string[]) {
	const r = werk(d, args);
	check(r.code === 0, `werk ${args.join(" ")} exits 0, got ${r.code}: ${r.out}`);
	return r.out;
}

export function add(d: string, id: string, extra: string[] = [], parent?: string) {
	return must(d, ["add", id, "--title", `Title ${id}`, "--why", "because", "--body", `Body of ${id}`, ...(parent ? ["--parent", parent] : []), ...extra]);
}

/** The person accepts a ghost. The accept operation belongs to v0/07; it is called `accept`. */
export function accept(d: string, id: string) {
	return must(d, ["accept", id]);
}

/** The card reaches decided through the decide check (v0/08); it is called `decide`. */
export function decide(d: string, id: string) {
	return must(d, ["decide", id]);
}

export function show(d: string, id: string) {
	return must(d, ["show", id]);
}

export function ticketDir(files: Record<string, string>): string {
	const d = project();
	mkdirSync(join(d, "tickets"));
	for (const [n, t] of Object.entries(files)) writeFileSync(join(d, "tickets", n), t);
	return d;
}

export function ticketText(over: Partial<Record<"blocked_by" | "stories" | "build", string>> = {}): string {
	const v = { blocked_by: "", stories: "1", build: "A person logs in with a password.", ...over };
	return `title: A person can log in
cites: login
blocked_by: ${v.blocked_by}
stories: ${v.stories}
touches: login screen

## What to build

${v.build}

## Acceptance criteria

- [ ] A person with a password reaches the home page.

## Checks

- \`make test\`
`;
}
