import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchAgent, readLaunches } from "./hd-lib-B";

test("a plain agent launch reaches the fake and records its role", () => {
	// Given the test run started with the cleaned environment
	expect(process.env.WERK_HOME_MARK).toBeUndefined();
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "hd031-")));
	// And a script: role builder, one reply, an output event line then an edit writing hello.txt
	const script = join(dir, "script.json");
	writeFileSync(
		script,
		JSON.stringify({
			roles: { builder: { replies: [[{ event: { type: "assistant", text: "scripted line" } }, { edit: { path: "hello.txt", content: "hi" } }]] } },
		}),
	);
	// When the test starts the agent by its plain name with the role builder in its environment
	const run = launchAgent(dir, script, "builder", ["--print", "--flag", "x"]);
	// Then the output shows the scripted event line
	expect(run.code).toBe(0);
	expect(run.lines).toContain(JSON.stringify({ type: "assistant", text: "scripted line" }));
	// And hello.txt exists in the project folder
	expect(existsSync(join(dir, "hello.txt"))).toBe(true);
	expect(readFileSync(join(dir, "hello.txt"), "utf8")).toBe("hi");
	// And the launch record beside the script shows one launch with role builder and the given arguments
	expect(existsSync(`${script}.launches.jsonl`)).toBe(true);
	const launches = readLaunches(script).filter((e) => e.kind === "launch");
	expect(launches).toHaveLength(1);
	expect(launches[0]?.role).toBe("builder");
	expect(launches[0]?.args).toEqual(["--print", "--flag", "x"]);
});
