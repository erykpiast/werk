# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: .werk-heldout/w-18.5.e2e.ts >> a removed card and a discarded ghost stop linking, and a restore brings the link back
- Location: .werk-heldout/w-18.5.e2e.ts:4:1

# Error details

```
Error: Command failed: bun /private/var/folders/xc/_stjh9891jq3t3gsp9j1vy4h0000gn/T/werk-heldout-wt-fXeS0k/src/cli/werk.ts accept legacy-importer --actor you
unknown verb accept
Usage: werk <verb> [arguments]

werk add <id> --title "..." [--kind card|option|source] [--why "..."] [--body "..."] [--parent <id>] [--status open|proto] [--who you|me|prototype] [--no-basis] [--unchallenged] [--why_not "..."] [--url "..."] [--finding "..."] [--obligation <id>] [--actor agent|you]
    Propose a new node as a ghost: a card, an option or a source
werk edit <id> [--body "..."] [--why "..."] [--who you|me|prototype] [--no-basis "<why>"] [--unchallenged "<why>"] [--actor agent|you]
    Change the body or why of an open or proto card, or set who or a waiver
werk init [--actor agent|you]
    Create an empty map with the two top cards what and how
werk link <from> <to> --type refines|depends_on|supported_by|alternative_to [--why "..."] [--actor agent|you]
    Link two nodes with one of the four link types
werk move <id> --parent <id> [--actor agent|you]
    Move a card under another parent
werk retitle <id> <title> [--actor agent|you]
    Change the title of an open or proto card
werk serve [--port 4000] [--actor agent|you]
    Start the werk server
werk show [<id>] [--actor agent|you]
    Print one card with its why, body, kind, status and who decides
werk ticket <check> [<folder>] [--cards a,b] [--spec <file>] [--actor agent|you]
    Board operations on tickets, and the ticket checks
werk unlink <from> <to> --type refines|depends_on|supported_by|alternative_to [--actor agent|you]
    Take one link out of the map

```

# Test source

```ts
  1  | // Playwright runs under Node, so this file uses Node APIs only.
  2  | import { type ChildProcess, execFileSync, spawn } from "node:child_process";
  3  | import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
  4  | import { tmpdir } from "node:os";
  5  | import { join, resolve } from "node:path";
  6  | import type { Page } from "@playwright/test";
  7  | 
  8  | const root = resolve(process.cwd());
  9  | const env = (extra: Record<string, string> = {}) => ({
  10 | 	...process.env,
  11 | 	BUN_OPTIONS: `--preload=${join(root, "scripts/verbs-plugin.ts")}`,
  12 | 	...extra,
  13 | });
  14 | 
> 15 | export const werk = (cwd: string, args: string[]) => execFileSync("bun", [join(root, "src/cli/werk.ts"), ...args], { cwd, env: env(), encoding: "utf8" });
     |                                                      ^ Error: Command failed: bun /private/var/folders/xc/_stjh9891jq3t3gsp9j1vy4h0000gn/T/werk-heldout-wt-fXeS0k/src/cli/werk.ts accept legacy-importer --actor you
  16 | 
  17 | export type Map18 = { dir: string; stop(): void; open(page: Page, id: string): Promise<void> };
  18 | 
  19 | /** A scratch project served by this checkout's own `werk serve`. Cards are [id, body]; the person accepts each one. */
  20 | export async function serveMap(cards: [string, string][], ghosts: [string, string][] = []): Promise<Map18> {
  21 | 	const base = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-w18-")));
  22 | 	const dir = join(base, "proj");
  23 | 	mkdirSync(dir);
  24 | 	execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  25 | 	werk(dir, ["init"]);
  26 | 	const addCard = (id: string, body: string) => werk(dir, ["add", id, "--title", `Title ${id}`, "--why", "because", "--body", body]);
  27 | 	for (const [id, body] of cards) {
  28 | 		addCard(id, body);
  29 | 		werk(dir, ["accept", id, "--actor", "you"]);
  30 | 	}
  31 | 	for (const [id, body] of ghosts) addCard(id, body);
  32 | 	let out = "";
  33 | 	const proc: ChildProcess = spawn("bun", [join(root, "src/cli/werk.ts"), "serve", "--port", "0"], {
  34 | 		cwd: dir,
  35 | 		env: env({ WERK_USER_DIR: join(base, "user"), WERK_OPEN: "true" }),
  36 | 	});
  37 | 	proc.stdout?.on("data", (c) => { out += c; });
  38 | 	proc.stderr?.on("data", (c) => { out += c; });
  39 | 	const stop = () => {
  40 | 		try { execFileSync("pkill", ["-P", String(proc.pid)]); } catch {}
  41 | 		proc.kill("SIGKILL");
  42 | 	};
  43 | 	let port = 0;
  44 | 	for (let i = 0; i < 400 && !port; i++) {
  45 | 		const m = out.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
  46 | 		if (m) port = Number(m[1]);
  47 | 		else await new Promise((r) => setTimeout(r, 50));
  48 | 	}
  49 | 	if (!port) {
  50 | 		stop();
  51 | 		throw new Error("werk serve did not start: " + out);
  52 | 	}
  53 | 	const url = `http://127.0.0.1:${port}`;
  54 | 	const list = (await (await fetch(`${url}/projects`)).json()) as { path: string; address: string }[];
  55 | 	const entry = list.find((e) => e.path === dir);
  56 | 	if (!entry) {
  57 | 		stop();
  58 | 		throw new Error("project not on the list: " + JSON.stringify(list));
  59 | 	}
  60 | 	return {
  61 | 		dir,
  62 | 		stop,
  63 | 		open: async (page, id) => {
  64 | 			await page.goto(`${url}${entry.address}`);
  65 | 			await page.getByText(id, { exact: false }).first().click();
  66 | 		},
  67 | 	};
  68 | }
  69 | 
```