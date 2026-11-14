import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, root } from "./lib.ts";
const out = join(mkdtempSync(join(tmpdir(), "heldout-036-")), "dir.txt");
const p = Bun.spawnSync(["bun", "test", "./.werk-heldout/inner-03.6.ts"], {
	cwd: root,
	env: { ...process.env, HELDOUT_OUT: out },
	stdout: "pipe",
	stderr: "pipe",
});
const text = p.stdout.toString() + p.stderr.toString();
check(p.exitCode !== 0, "run should fail overall: " + text);
check(/on purpose 03\.6/.test(text), "third test's own error missing: " + text);
check(/^\s*2 pass/m.test(text) && /^\s*1 fail/m.test(text), "expected 2 pass, 1 fail: " + text);
check(/\(fail\)\s+third/.test(text), "third not failed: " + text);
check(existsSync(out), "third test did not run");
check(!existsSync(readFileSync(out, "utf8")), "project folder still exists");
