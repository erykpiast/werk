import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const tmp = mkdtempSync(join(tmpdir(), "bb-036-"));
const pathfile = join(tmp, "path.txt");
const r = Bun.spawnSync(
	["bun", "test", join(import.meta.dir, "bb-B-03.6-inner.test.ts")],
	{ cwd: root, env: { ...process.env, CI: "true", BB_PATHFILE: pathfile }, stdout: "pipe", stderr: "pipe" },
);
const text = r.stdout.toString() + r.stderr.toString();
const fails: string[] = [];
const need = (ok: boolean, m: string) => { if (!ok) fails.push(m); };
need(/ 2 pass/.test(text) && / 1 fail/.test(text), "expected exactly 2 pass and 1 fail");
need(/\(fail\) third/.test(text), "third test did not fail");
need(text.includes("ON PURPOSE"), "third test's own error not shown");
need(r.exitCode !== 0, "run should exit non-zero");
need(existsSync(pathfile), "third test did not record its folder");
if (existsSync(pathfile)) {
	const dir = readFileSync(pathfile, "utf8");
	need(!existsSync(dir), `project folder still exists: ${dir}`);
}
rmSync(tmp, { recursive: true, force: true });
if (fails.length) { console.error(fails.join("\n")); console.error(text); process.exit(1); }
console.log("ok");
