import { expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";

test("02.1 child env is cleaned", async () => {
  const p = Bun.spawn(["env"], { stdout: "pipe" });
  const out = await new Response(p.stdout).text();
  await p.exited;
  const env = Object.fromEntries(out.split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  for (const n of Object.keys(env)) expect(/^(WERK|AGENT|CLAUDE|ANTHROPIC|GIT)/.test(n)).toBe(false);
  expect(env.KEEP_ME_VISIBLE).toBe("visible");
  expect(existsSync(env.HOME)).toBe(true);
  expect(readdirSync(env.HOME)).toEqual([]);
  expect(env.HOME).not.toBe(env.REAL_HOME_FOR_TEST);
});

test("02.2 unnamed settings absent via shell", async () => {
  const p = Bun.spawn(["sh", "-c", 'printf "[%s][%s]" "$WERK_MADE_UP_QQ" "$GIT_MADE_UP_QQ"'], { stdout: "pipe" });
  expect(await new Response(p.stdout).text()).toBe("[][]");
});

test("02.3 fake agent found first", async () => {
  const p = Bun.spawn(["sh", "-c", "command -v claude"], { stdout: "pipe" });
  const out = (await new Response(p.stdout).text()).trim();
  expect(out.endsWith("/test/fake-bin/claude")).toBe(true);
  expect(Bun.which("claude")?.endsWith("/test/fake-bin/claude")).toBe(true);
});

test("02.4 fake agent fails without script or role", async () => {
  const p = Bun.spawn(["claude"], { stdout: "pipe", stderr: "pipe" });
  const [o, e] = [await new Response(p.stdout).text(), await new Response(p.stderr).text()];
  expect(await p.exited).not.toBe(0);
  expect(e).toContain("SCRIPT");
  expect(o).toBe("");
});
