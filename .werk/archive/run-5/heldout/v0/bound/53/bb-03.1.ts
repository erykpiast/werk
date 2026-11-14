import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readRecord } from "../tests/support/fake-script";
import { projectScope } from "../tests/support/fixture";
import { launchIn, writeScript } from "./bb-B-lib.ts";

const project = projectScope();

test("03.1 a plain agent launch reaches the fake and records its role", () => {
	const { dir } = project();
	const scriptPath = writeScript(dir, {
		roles: {
			builder: {
				replies: [
					[
						{ event: { type: "assistant", text: "scripted line" } },
						{ edit: { path: "hello.txt", content: "hi" } },
					],
				],
			},
		},
	});
	const r = launchIn(dir, scriptPath, "builder", ["--print", "--foo"]);
	expect(r.code).toBe(0);
	expect(r.out).toContain(JSON.stringify({ type: "assistant", text: "scripted line" }));
	expect(existsSync(join(r.cwd, "hello.txt"))).toBe(true);
	expect(readFileSync(join(r.cwd, "hello.txt"), "utf8")).toBe("hi");
	const launches = readRecord(scriptPath).filter((e) => e.kind === "launch");
	expect(launches).toHaveLength(1);
	expect(launches[0]).toMatchObject({ role: "builder", args: ["--print", "--foo"] });
});
