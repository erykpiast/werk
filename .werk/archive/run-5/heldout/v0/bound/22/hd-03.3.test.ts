import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchAgent, readLaunches } from "./hd-lib-B";

test("a launch with a missing script or role fails and names what is missing", () => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "hd033-")));
	// Given the fake agent is started by its plain name; When no script in its environment
	const noScript = launchAgent(dir, undefined, "builder");
	expect(noScript.code).not.toBe(0);
	expect(noScript.code).not.toBeNull();
	expect(noScript.err.toLowerCase()).toContain("script");
	expect(noScript.err).toContain("WERK_FAKE_SCRIPT");
	// When a script but no role
	const script = join(dir, "script.json");
	writeFileSync(script, JSON.stringify({ roles: { builder: { replies: [[{ event: { type: "x" } }]] } } }));
	const noRole = launchAgent(dir, script, undefined);
	expect(noRole.code).not.toBe(0);
	expect(noRole.code).not.toBeNull();
	expect(noRole.err.toLowerCase()).toContain("role");
	expect(noRole.err).toContain("WERK_AGENT_ROLE");
	// And no launch is recorded as played
	expect(noRole.out).toBe("");
	expect(readLaunches(script).filter((e) => e.kind === "launch")).toHaveLength(0);
	expect(existsSync(`${script}.launches.jsonl`)).toBe(false);
});
