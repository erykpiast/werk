import { cpSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const base = process.env.WERK_BASE;
if (!base) { console.error("FAIL: WERK_BASE not set"); process.exit(1); }
const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-c-")));
const u = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-cu-")));
cpSync(base, dir, { recursive: true });
const entry = ["bun", "--preload", join(root, "scripts/verbs-plugin.ts"), join(root, "src/cli/werk.ts")];
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("WERK_") && !k.startsWith("GIT_")) env[k] = v;
env.WERK_USER_DIR = u;
const werk = (args: string[]) => {
	const r = Bun.spawnSync([...entry, ...args], { cwd: dir, env, stdout: "pipe", stderr: "pipe" });
	return { code: r.exitCode as number, all: r.stdout.toString() + r.stderr.toString(), out: r.stdout.toString() };
};
let bad = 0;
const ok = (c: boolean, m: string) => { if (!c) { bad++; console.error("FAIL: " + m); } };
const must = (a: string[]) => { const r = werk(a); if (r.code !== 0) { console.error(`FAIL: setup werk ${a.join(" ")}: ${r.all}`); process.exit(1); } };

must(["add", "c", "--title", "T", "--why", "w", "--body", "b", "--parent", "what"]);
must(["accept", "c", "--actor", "you"]);
const m = ["--form", "metric", "--source", "analytics", "--metric", "signups", "--window", "30d", "--min-sample", "100"];
const r = werk(["kill", "c", ...m]);
ok(r.code !== 0 && /threshold/.test(r.all), "metric without threshold refused and names threshold: " + r.all);
const s0 = werk(["show", "c"]);
ok(s0.code === 0 && !/kill criteri/i.test(s0.out), "show lists no kill criterion: " + s0.out);
must(["kill", "c", "--form", "manual", "--text", "Author runs a pricing test with ten customers"]);
must(["kill", "c", ...m, "--threshold", "50"]);
const st = werk(["kill-state", "c", "2", "fired"]);
ok(st.code === 0, "kill-state fired: " + st.all);
const out = werk(["show", "c"]).out;
ok(/1\..*Author runs a pricing test with ten customers/.test(out), "criterion 1 manual: " + out);
ok(/2\..*signups/.test(out), "criterion 2 metric: " + out);
ok(/2\..*fired/.test(out), "criterion 2 fired: " + out);
process.exit(bad ? 1 : 0);
