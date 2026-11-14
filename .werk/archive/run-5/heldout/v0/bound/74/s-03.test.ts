import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAKE_AGENT_BIN } from "../tests/support/env";
import { launchEnv, readRecord, writeScript } from "../tests/support/fake-script";
import { withProject } from "../tests/support/fixture";

const setup = join(import.meta.dir, "..", "tests", "setup.ts");
const msg = `${JSON.stringify({ type: "user", message: { role: "user", content: "go" } })}\n`;

function launch(env: Record<string, string | undefined>, cwd: string, args: string[] = []) {
	const p = Bun.spawnSync(["claude", ...args], { cwd, env, stdin: Buffer.from(msg), stdout: "pipe", stderr: "pipe" });
	return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

test("03.1 plain launch reaches the fake and records the role", async () => {
	await withProject((p) => {
		const script = writeScript(p.dir, {
			roles: { builder: { replies: [[{ event: { type: "output", text: "scripted" } }, { edit: { path: "hello.txt", content: "hi" } }]] } },
		});
		const r = launch(launchEnv(script, "builder"), p.dir, ["--print", "--flag-x"]);
		expect(r.code).toBe(0);
		expect(r.out).toContain(JSON.stringify({ type: "output", text: "scripted" }));
		expect(existsSync(join(p.dir, "hello.txt"))).toBe(true);
		const launches = readRecord(script).filter((e) => e.kind === "launch");
		expect(launches).toHaveLength(1);
		expect(launches[0]).toMatchObject({ role: "builder", args: ["--print", "--flag-x"] });
	});
});

test("03.2 prefixed settings do not reach a child; unrelated stay; home empty; fake first", () => {
	const src = `
		const sh = Bun.spawnSync(["sh","-c","env; echo HOMEIS=$HOME; echo FOUND=$(command -v claude)"]);
		console.log(JSON.stringify({ out: sh.stdout.toString(), home: process.env.HOME, which: Bun.which("claude") }));`;
	const p = Bun.spawnSync([process.execPath, "--preload", setup, "-e", src], {
		env: { ...process.env, WERK_X: "1", CLAUDE_Y: "1", GIT_Z: "1", UNRELATED_KEEP: "yes", HOME: "/real/home-of-person" },
		stdout: "pipe",
		stderr: "pipe",
	});
	expect(p.stderr.toString()).toBe("");
	const seen = JSON.parse(p.stdout.toString()) as { out: string; home: string; which: string };
	for (const n of ["WERK_X", "CLAUDE_Y", "GIT_Z"]) expect(seen.out).not.toContain(`${n}=`);
	expect(seen.out).toContain("UNRELATED_KEEP=yes");
	expect(seen.home).not.toBe("/real/home-of-person");
	expect(readdirSync(seen.home)).toEqual([]);
	expect(seen.out).toContain(`FOUND=${join(FAKE_AGENT_BIN, "claude")}`);
	expect(seen.which).toBe(join(FAKE_AGENT_BIN, "claude"));
});

test("03.3 missing script or role fails and names it; nothing played", async () => {
	await withProject((p) => {
		const none = { ...launchEnv("x", "builder") } as Record<string, string | undefined>;
		delete none.WERK_FAKE_SCRIPT;
		const a = launch(none, p.dir);
		expect(a.code).not.toBe(0);
		expect(a.err).toContain("WERK_FAKE_SCRIPT");
		const script = writeScript(p.dir, { roles: { builder: { replies: [[]] } } });
		const norole = { ...launchEnv(script, "builder") } as Record<string, string | undefined>;
		delete norole.WERK_AGENT_ROLE;
		const b = launch(norole, p.dir);
		expect(b.code).not.toBe(0);
		expect(b.err).toContain("WERK_AGENT_ROLE");
		expect(existsSync(`${script}.launches.jsonl`)).toBe(false);
	});
});

test("03.4 each launch plays the next reply; third fails", async () => {
	await withProject((p) => {
		const script = writeScript(p.dir, {
			roles: { grader: { replies: [[{ event: { type: "first" } }], [{ event: { type: "second" } }]] } },
		});
		const env = launchEnv(script, "grader");
		const one = launch(env, p.dir);
		expect(one.out).toContain("first");
		const two = launch(env, p.dir);
		expect(two.out).toContain("second");
		const three = launch(env, p.dir);
		expect(three.code).not.toBe(0);
		expect(three.err).toMatch(/2 replies/);
		expect(readRecord(script).filter((e) => e.kind === "launch" && e.role === "grader")).toHaveLength(3);
	});
});

test("03.5 edits leading outside fail and write nothing", async () => {
	await withProject((p) => {
		const outer = mkdtempSync(join(tmpdir(), "heldout-outside-"));
		const start = join(p.dir, "start");
		mkdirSync(start);
		symlinkSync(outer, join(start, "lnk"));
		const escape = join("..", `escaped-${Date.now()}.txt`);
		const scripts = [
			[{ edit: { path: "ok.txt", content: "x" } }, { edit: { path: escape, content: "x" } }],
			[{ edit: { path: "ok2.txt", content: "x" } }, { edit: { path: "lnk/out.txt", content: "x" } }],
		];
		for (const [i, reply] of scripts.entries()) {
			const dir = join(p.dir, `s${i}`);
			mkdirSync(dir);
			const script = writeScript(dir, { roles: { builder: { replies: [reply] } } });
			const r = launch(launchEnv(script, "builder"), start);
			expect(r.code).not.toBe(0);
		}
		expect(readdirSync(outer)).toEqual([]);
		expect(existsSync(join(p.dir, escape.replace("..\/", "")))).toBe(false);
		expect(existsSync(join(p.dir, `escaped-${escape.slice(11)}`))).toBe(false);
		expect(readdirSync(p.dir).filter((n) => n.startsWith("escaped-"))).toEqual([]);
		expect(existsSync(join(start, "ok.txt"))).toBe(false);
		expect(existsSync(join(start, "ok2.txt"))).toBe(false);
	});
});
