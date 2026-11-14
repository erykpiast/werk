# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: .werk-heldout/r-18.5.e2e.ts >> a removed card and a discarded ghost stop linking, and a restore brings the link back
- Location: .werk-heldout/r-18.5.e2e.ts:4:1

# Error details

```
TimeoutError: locator.click: Timeout 5000ms exceeded.
Call log:
  - waiting for getByText('Host card').first()

```

# Page snapshot

```yaml
- generic [active] [ref=e1]: werk
```

# Test source

```ts
  1  | import { type ChildProcess, execFileSync, spawn } from "node:child_process";
  2  | import { cpSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
  3  | import { tmpdir } from "node:os";
  4  | import { basename, join, resolve } from "node:path";
  5  | import type { Page } from "@playwright/test";
  6  | 
  7  | const root = resolve(process.cwd());
  8  | 
  9  | export type Card = { id: string; title: string; body?: string; ghost?: boolean };
  10 | 
  11 | function cleanEnv(extra: Record<string, string>): Record<string, string> {
  12 | 	const env: Record<string, string> = {};
  13 | 	for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("WERK_") && !k.startsWith("GIT_")) env[k] = v;
  14 | 	return { ...env, ...extra };
  15 | }
  16 | 
  17 | /** Serves a copy of this checkout, with a seeded map, as the one project of a fresh server. */
  18 | export async function serveMap(cards: Card[]) {
  19 | 	const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-r18-")));
  20 | 	const u = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-r18u-")));
  21 | 	for (const n of ["src", "scripts", "package.json", "bunfig.toml", "tsconfig.json", ".bun-version", "client"]) cpSync(join(root, n), join(dir, n), { recursive: true });
  22 | 	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
  23 | 	execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir, env: cleanEnv({}) });
  24 | 	mkdirSync(join(dir, ".werk"));
  25 | 	const ev = (e: object) => JSON.stringify(e);
  26 | 	const lines = [
  27 | 		ev({ type: "rooted", id: "what", title: "What we build", why: "w" }),
  28 | 		ev({ type: "rooted", id: "how", title: "How we build it", why: "h" }),
  29 | 		...cards.flatMap((c) => [
  30 | 			ev({ type: "added", id: c.id, kind: "card", title: c.title, why: "", body: c.body ?? "", status: "open", parent: "what" }),
  31 | 			...(c.ghost ? [] : [ev({ type: "accepted", id: c.id })]),
  32 | 		]),
  33 | 	];
  34 | 	writeFileSync(join(dir, ".werk/log.jsonl"), lines.join("\n") + "\n");
  35 | 	const env = cleanEnv({ WERK_USER_DIR: u });
  36 | 	const proc: ChildProcess = spawn("bun", [join(dir, "src/cli/werk.ts"), "serve", "--port", "0"], { cwd: dir, env });
  37 | 	let out = "";
  38 | 	proc.stdout?.on("data", (c) => { out += c; });
  39 | 	proc.stderr?.on("data", (c) => { out += c; });
  40 | 	const end = Date.now() + 20000;
  41 | 	while (Date.now() < end && !/serves on/.test(out)) await new Promise((r) => setTimeout(r, 50));
  42 | 	const m = out.match(/serves on (http:\/\/127\.0\.0\.1:\d+)/);
  43 | 	const stop = () => {
  44 | 		try { execFileSync("pkill", ["-P", String(proc.pid)]); } catch {}
  45 | 		try { process.kill(proc.pid as number, "SIGKILL"); } catch {}
  46 | 	};
  47 | 	if (!m) { stop(); throw new Error("werk serve did not start: " + out); }
  48 | 	const werk = (args: string[]) => {
  49 | 		try { return { code: 0, out: execFileSync("bun", [join(dir, "src/cli/werk.ts"), ...args], { cwd: dir, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) }; }
  50 | 		catch (e) { const x = e as { status: number; stdout: string; stderr: string }; return { code: x.status, out: `${x.stdout}${x.stderr}` }; }
  51 | 	};
  52 | 	return { url: `${m[1]}/p/${encodeURIComponent(basename(dir))}/`, dir, stop, werk };
  53 | }
  54 | 
  55 | /** The person opens the project, then a card by its title on the map. */
  56 | export async function openCard(page: Page, url: string, title: string) {
  57 | 	await page.goto(url);
> 58 | 	await page.getByText(title).first().click({ timeout: 5000 });
     |                                      ^ TimeoutError: locator.click: Timeout 5000ms exceeded.
  59 | }
  60 | 
```