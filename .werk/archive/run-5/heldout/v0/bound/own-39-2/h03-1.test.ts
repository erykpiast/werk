import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { launch, projectCopy, records, writeScript } from "./h03-lib.ts";

test("03.1 a plain agent launch reaches the fake and records its role", async () => {
	const dir = projectCopy();
	const script = writeScript(dir, {
		builder: {
			replies: [[{ type: "event", event: { type: "assistant", text: "scripted-line" } }, { type: "edit", path: "hello.txt", content: "hi" }]],
		},
	});
	const r = await launch(dir, { WERK_FAKE_SCRIPT: script, WERK_AGENT_ROLE: "builder" }, ["--flag", "value"]);
	expect(r.err).toBe("");
	expect(r.code).toBe(0);
	expect(r.out).toContain('"text":"scripted-line"');
	expect(existsSync(join(dir, "hello.txt"))).toBe(true);
	expect(readFileSync(join(dir, "hello.txt"), "utf8")).toBe("hi");
	const launches = records(script).filter((l) => l.kind === "launch");
	expect(launches.length).toBe(1);
	expect(launches[0]?.role).toBe("builder");
	expect(launches[0]?.args).toEqual(["--flag", "value"]);
});
