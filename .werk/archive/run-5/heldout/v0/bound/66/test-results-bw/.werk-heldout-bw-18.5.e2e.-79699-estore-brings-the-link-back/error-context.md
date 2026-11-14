# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: .werk-heldout/bw-18.5.e2e.ts >> a removed card and a discarded ghost stop linking, and a restore brings the link back
- Location: .werk-heldout/bw-18.5.e2e.ts:5:1

# Error details

```
Error: the map shows the card "Reader card" to open

expect(locator).toBeVisible() failed

Locator: getByText('Reader card', { exact: true }).first()
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - the map shows the card "Reader card" to open getByText('Reader card', { exact: true }).first() with timeout 5000ms
  - waiting for getByText('Reader card', { exact: true }).first()

```

```yaml
- text: werk
```

# Test source

```ts
  1  | // Helpers of the browser tests of the card body: a served scratch project and a way to open a card.
  2  | import { expect, type Page } from "@playwright/test";
  3  | import { basename } from "node:path";
  4  | import { ok, project, type Project, serve, type Serve } from "./bw-lib.ts";
  5  | 
  6  | export type Cards = { id: string; title: string; body?: string; parent?: string }[];
  7  | 
  8  | /** A scratch project with real cards, served by this checkout's own command line. */
  9  | export async function served(cards: Cards): Promise<{ p: Project; s: Serve }> {
  10 | 	const p = project();
  11 | 	for (const c of cards) {
  12 | 		ok(p, "add", c.id, "--title", c.title, ...(c.body === undefined ? [] : ["--body", c.body]), ...(c.parent ? ["--parent", c.parent] : []));
  13 | 		ok(p, "accept", c.id, "--actor", "you");
  14 | 	}
  15 | 	const s = await serve(p.dir, { ...p.env, WERK_OPEN: "/usr/bin/true" });
  16 | 	return { p, s };
  17 | }
  18 | 
  19 | /** The person opens the project in the browser and opens the card: a click on its title. */
  20 | export async function openCard(page: Page, p: Project, s: Serve, card: { id: string; title: string }): Promise<void> {
  21 | 	await page.goto(`${s.url}/p/${encodeURIComponent(basename(p.dir))}/`);
  22 | 	const entry = page.getByText(card.title, { exact: true }).first();
> 23 | 	await expect(entry, `the map shows the card "${card.title}" to open`).toBeVisible({ timeout: 5000 });
     |                                                                        ^ Error: the map shows the card "Reader card" to open
  24 | 	await entry.click();
  25 | }
  26 | 
```