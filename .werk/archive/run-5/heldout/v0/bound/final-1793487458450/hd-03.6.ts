// Runs `bun test` on three throwaway tests (component, server, failing project test) in a copy of the checkout.
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, finish, need } from "./hd-lib";
import { copyCheckout } from "./hd-lib-B";

const co = copyCheckout();
const out = join(realpathSync(mkdtempSync(join(tmpdir(), "hd036-"))), "seen.json");
writeFileSync(
	join(co, "tests/hd-three.test.ts"),
	`import { afterEach, expect, test } from "bun:test";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { projectScope } from "./support/fixture";
const project = projectScope();
afterEach(() => { document.body.replaceChildren(); });
test("one component", () => {
	const b = document.createElement("button");
	b.textContent = "press";
	document.body.append(b);
	expect(document.body.querySelector("button")?.textContent).toBe("press");
	b.remove();
	expect(document.body.querySelector("button")).toBeNull();
});
test("two server", async () => {
	const server = Bun.serve({ port: 0, fetch: () => new Response("pong") });
	try {
		const reply = await fetch("http://localhost:" + server.port + "/");
		expect(await reply.text()).toBe("pong");
	} finally {
		await server.stop(true);
	}
});
test("three fails on purpose", () => {
	const { dir, logPath } = project();
	writeFileSync(process.env.HD_OUT as string, JSON.stringify({ dir, git: existsSync(join(dir, ".git")), map: existsSync(join(dir, ".werk")), mapEntries: readdirSync(join(dir, ".werk")), log: existsSync(logPath) }));
	throw new Error("HD_OWN_ERROR_THREE");
});
`,
);
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(WERK_|GIT_)/.test(k) && k !== "BUN_OPTIONS") env[k] = v;
env.HD_OUT = out;
const r = Bun.spawnSync(["bun", "test", "./tests/hd-three.test.ts"], { cwd: co, env, stdout: "pipe", stderr: "pipe", timeout: 90000 });
const all = r.stdout.toString() + r.stderr.toString();
console.log(all);
need(existsSync(out), "the third test ran and recorded its project folder");
const seen = JSON.parse(readFileSync(out, "utf8")) as { dir: string; git: boolean; map: boolean; mapEntries: string[]; log: boolean };
check(!/\(fail\) one component/.test(all), "the component test does not fail");
check(!/\(fail\) two server/.test(all) && /\b2 pass\b/.test(all), "the server test reaches the local test server and passes");
check(/\(fail\) three fails on purpose/.test(all) && all.includes("HD_OWN_ERROR_THREE"), "the third test fails with its own error");
check(/\b2 pass\b/.test(all) && /\b1 fail\b/.test(all), "2 pass, 1 fail");
check(r.exitCode !== 0, "the run exits non-zero");
check(seen.git && seen.map && !seen.log && seen.mapEntries.length === 0, `third test got a git repository and an empty map: ${JSON.stringify(seen)}`);
check(!existsSync(seen.dir), `the project folder of the third test is gone after the run: ${seen.dir}`);
finish();
