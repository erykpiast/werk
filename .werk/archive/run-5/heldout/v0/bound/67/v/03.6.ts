import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { done, ok, root } from "./lib.ts";
import { tmpDir } from "./lib-g2.ts";

const out = join(tmpDir(), "dir.txt");
const r = Bun.spawnSync(["bun", "test", "--timeout=30000", "./.werk-heldout/v/inner/03.6.test.ts"], {
	cwd: root,
	env: { ...(process.env as Record<string, string>), HELDOUT_OUT: out },
	stdout: "pipe",
	stderr: "pipe",
});
const all = r.stdout.toString() + r.stderr.toString();
ok(r.exitCode !== 0, "the run fails because of the third test");
ok(/\(fail\) heldout third fails on purpose/.test(all), "third test fails");
ok(all.includes("heldout deliberate failure"), "third test shows its own error");
ok(/\b2 pass\b/.test(all) && /\b1 fail\b/.test(all), "2 pass 1 fail");
let dir = "";
try {
	dir = readFileSync(out, "utf8");
} catch {}
ok(dir !== "", "third test made a project folder");
ok(dir !== "" && !existsSync(dir), `project folder is gone: ${dir}`);
done();
