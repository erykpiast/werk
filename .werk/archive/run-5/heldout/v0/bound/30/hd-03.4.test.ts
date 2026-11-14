import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchAgent, readLaunches } from "./hd-lib-B";

test("each launch of a role plays its next reply, and a launch past the last reply fails", () => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "hd034-")));
	const script = join(dir, "script.json");
	writeFileSync(
		script,
		JSON.stringify({
			roles: { grader: { replies: [[{ event: { type: "first" } }], [{ event: { type: "second" } }]] } },
		}),
	);
	const one = launchAgent(dir, script, "grader");
	expect(one.out).toContain("first");
	expect(one.out).not.toContain("second");
	const two = launchAgent(dir, script, "grader");
	expect(two.out).toContain("second");
	expect(two.out).not.toContain("first");
	const three = launchAgent(dir, script, "grader");
	expect(three.code).not.toBe(0);
	expect(three.code).not.toBeNull();
	expect(three.err).toContain("has 2 replies");
	const launches = readLaunches(script).filter((e) => e.kind === "launch" && e.role === "grader");
	expect(launches).toHaveLength(3);
	expect(launches.map((e) => e.launch)).toEqual([1, 2, 3]);
});
