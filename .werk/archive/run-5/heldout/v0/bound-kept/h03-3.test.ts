import { expect, test } from "bun:test";
import { launch, projectCopy, records, writeScript } from "./h03-lib.ts";

test("03.3 a launch with a missing script or role fails and names what is missing", async () => {
	const dir = projectCopy();
	const script = writeScript(dir, { builder: { replies: [[]] } });
	const noScript = await launch(dir, { WERK_AGENT_ROLE: "builder" });
	expect(noScript.code).not.toBe(0);
	expect(noScript.err).toContain("WERK_FAKE_SCRIPT");
	const noRole = await launch(dir, { WERK_FAKE_SCRIPT: script });
	expect(noRole.code).not.toBe(0);
	expect(noRole.err).toContain("WERK_AGENT_ROLE");
	expect(records(script).filter((l) => l.kind === "launch")).toEqual([]);
});
