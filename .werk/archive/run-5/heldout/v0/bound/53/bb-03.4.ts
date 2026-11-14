import { expect, test } from "bun:test";
import { readRecord } from "../tests/support/fake-script";
import { projectScope } from "../tests/support/fixture";
import { launchIn, writeScript } from "./bb-B-lib.ts";

const project = projectScope();

test("03.4 each launch plays its next reply; a launch past the last fails", () => {
	const { dir } = project();
	const say = (t: string) => ({ event: { type: "assistant", text: t } });
	const sp = writeScript(dir, {
		roles: { grader: { replies: [[say("first")], [say("second")]] } },
	});
	const one = launchIn(dir, sp, "grader");
	expect(one.code).toBe(0);
	expect(one.out).toContain("first");
	const two = launchIn(dir, sp, "grader");
	expect(two.code).toBe(0);
	expect(two.out).toContain("second");
	const three = launchIn(dir, sp, "grader");
	expect(three.code).not.toBe(0);
	expect(three.err).toContain("has 2 replies");
	const launches = readRecord(sp).filter((e) => e.kind === "launch" && e.role === "grader");
	expect(launches).toHaveLength(3);
});
