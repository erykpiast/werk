// Runs `bun test` on a throwaway test file in a copy of the checkout, from a shell with dirty settings.
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, finish, need } from "./hd-lib";
import { copyCheckout } from "./hd-lib-B";

const co = copyCheckout();
const out = join(realpathSync(mkdtempSync(join(tmpdir(), "hd032-"))), "seen.json");
writeFileSync(
	join(co, "tests/hd-seen.test.ts"),
	`import { test } from "bun:test";
import { readdirSync, writeFileSync } from "node:fs";
test("child", () => {
	const child = Bun.spawnSync(["sh", "-c", "env; echo HOME_IS=$HOME; echo FIRST=$(command -v claude); echo WHICHFIRST=$(which -a claude | head -1)"], { stdout: "pipe" }).stdout.toString();
	const home = process.env.HOME as string;
	writeFileSync(process.env.HD_OUT as string, JSON.stringify({ child, home, homeEntries: readdirSync(home) }));
});
`,
);
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(WERK_|GIT_|CLAUDE|ANTHROPIC_)/.test(k) && k !== "BUN_OPTIONS") env[k] = v;
Object.assign(env, {
	WERK_HD_SETTING: "w1",
	CLAUDE_HD_SETTING: "c1",
	ANTHROPIC_HD_SETTING: "a1",
	GIT_HD_SETTING: "g1",
	HD_UNRELATED_SETTING: "keepme",
	HD_OUT: out,
});
const realHome = env.HOME;
const r = Bun.spawnSync(["bun", "test", "./tests/hd-seen.test.ts"], { cwd: co, env, stdout: "pipe", stderr: "pipe", timeout: 90000 });
console.log((r.stdout.toString() + r.stderr.toString()).split("\n").slice(-8).join("\n"));
need(r.exitCode === 0 && existsSync(out), "the throwaway test ran and wrote its result");
const seen = JSON.parse(readFileSync(out, "utf8")) as { child: string; home: string; homeEntries: string[] };
for (const name of ["WERK_HD_SETTING", "CLAUDE_HD_SETTING", "ANTHROPIC_HD_SETTING", "GIT_HD_SETTING"])
	check(!seen.child.includes(`${name}=`), `${name} does not reach the child`);
check(seen.child.includes("HD_UNRELATED_SETTING=keepme"), "the unrelated setting reaches the child");
check(seen.home !== realHome, `home folder (${seen.home}) is not the real home (${realHome})`);
check(seen.homeEntries.length === 0, `home folder is empty, has: ${seen.homeEntries.join(",")}`);
const first = seen.child.match(/FIRST=(.*)/)?.[1] ?? "";
const which1 = seen.child.match(/WHICHFIRST=(.*)/)?.[1] ?? "";
check(first.includes("tests/fake-agent/bin/claude"), `command -v claude finds the fake first: "${first}"`);
check(which1.includes("tests/fake-agent/bin/claude"), `first match of which -a claude is the fake: "${which1}"`);
finish();
