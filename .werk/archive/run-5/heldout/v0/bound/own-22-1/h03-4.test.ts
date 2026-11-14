import { expect, test } from "bun:test";
import { launch, projectCopy, records, writeScript } from "./h03-lib.ts";

test("03.4 each launch of a role plays its next reply, and a launch past the last reply fails", async () => {
	const dir = projectCopy();
	const script = writeScript(dir, {
		grader: {
			replies: [[{ type: "event", event: { type: "assistant", text: "first" } }], [{ type: "event", event: { type: "assistant", text: "second" } }]],
		},
	});
	const env = { WERK_FAKE_SCRIPT: script, WERK_AGENT_ROLE: "grader" };
	const one = await launch(dir, env);
	expect(one.out).toContain("first");
	const two = await launch(dir, env);
	expect(two.out).toContain("second");
	const three = await launch(dir, env);
	expect(three.code).not.toBe(0);
	expect(three.err).toMatch(/has 2 replies/);
	const launches = records(script).filter((l) => l.kind === "launch" && l.role === "grader");
	expect(launches.length).toBe(3);
});
