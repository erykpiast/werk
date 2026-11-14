import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { done, ok, root, tmp } from "./t9-lib.ts";

const dirFile = join(tmp(), "dir.txt");
const r = Bun.spawnSync(["bun", "test", "./.werk-heldout/t9-03.6.inner.ts"], {
	cwd: root,
	env: { ...process.env, T9_DIR_FILE: dirFile, CI: "true" } as Record<string, string>,
	stdout: "pipe",
	stderr: "pipe",
});
const text = r.stdout.toString() + r.stderr.toString();
ok(text.includes("T9-SERVER-REACHED"), `the server test reaches the local server: ${text}`);
ok(/\b2 pass\b/.test(text), `server and component tests pass: ${text}`);
ok(text.includes("t9 deliberate failure") && /\(fail\) third test/.test(text), `third test fails with its own error: ${text}`);
ok(r.exitCode !== 0, "the run exits non-zero");
const dir = existsSync(dirFile) ? readFileSync(dirFile, "utf8") : "";
ok(dir !== "" && !existsSync(dir), `project folder of the third test is gone: ${dir}`);
done();
