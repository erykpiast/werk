import { readFileSync } from "node:fs";
import { join } from "node:path";
import { done, ok, root } from "./lib.ts";
import { tmpDir } from "./lib-g2.ts";

const out = join(tmpDir(), "seen.json");
const realHome = process.env.HOME ?? "";
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(WERK_|CLAUDE|ANTHROPIC_|GIT_)/.test(k)) env[k] = v;
Object.assign(env, { WERK_HELDOUT_X: "1", CLAUDE_HELDOUT_X: "1", GIT_HELDOUT_X: "1", HELDOUT_UNRELATED: "keep-me", HELDOUT_OUT: out });
const r = Bun.spawnSync(["bun", "test", "--timeout=30000", "./.werk-heldout/v/inner/03.2.test.ts"], { cwd: root, env, stdout: "pipe", stderr: "pipe" });
ok(r.exitCode === 0, `inner test run exits 0: ${r.stdout}${r.stderr}`);
let seen: { text: string; home: string; entries: string[]; which: string };
try {
	seen = JSON.parse(readFileSync(out, "utf8"));
} catch (e) {
	console.error("FAIL: inner test wrote no result", String(e));
	process.exit(1);
}
for (const n of ["WERK_HELDOUT_X", "CLAUDE_HELDOUT_X", "GIT_HELDOUT_X"]) ok(!seen.text.includes(`${n}=`), `${n} is absent`);
ok(seen.text.includes("HELDOUT_UNRELATED=keep-me"), "unrelated setting stays");
ok(seen.home !== "" && seen.home !== realHome, `home is not the real home: ${seen.home}`);
ok(seen.entries.length === 0, `home is empty: ${seen.entries}`);
const first = /FIRST=(.*)/.exec(seen.text)?.[1] ?? "";
ok(first.includes("fake-agent") && first.endsWith("/claude"), `fake agent is first: ${first}`);
ok(seen.which.includes("fake-agent"), `Bun.which finds the fake: ${seen.which}`);
done();
