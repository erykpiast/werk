import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const report = join(mkdtempSync(join(tmpdir(), "heldout036r-")), "dir.txt");
const p = Bun.spawnSync(["bun", "test", "./.werk-heldout/h03-6.fixture.ts"], {
	env: { ...process.env, HELDOUT_REPORT: report },
	stdout: "pipe",
	stderr: "pipe",
});
const text = p.stdout.toString() + p.stderr.toString();
const fail = (m: string) => {
	console.error(`FAIL: ${m}\n${text}`);
	process.exit(1);
};
if (!/\b2 pass\b/.test(text) || /\(fail\) (server|component)/.test(text)) fail("the component and server tests did not both pass");
if (!/\(fail\) third fails on purpose/.test(text) || !text.includes("third-test-own-error")) fail("the third test did not fail with its own error");
const dir = readFileSync(report, "utf8");
if (existsSync(dir)) fail(`the project folder of the third test still exists: ${dir}`);
console.log("ok");
