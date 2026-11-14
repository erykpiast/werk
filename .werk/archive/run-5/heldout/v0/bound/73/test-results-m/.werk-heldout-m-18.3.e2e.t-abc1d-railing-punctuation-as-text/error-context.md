# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: .werk-heldout/m-18.3.e2e.ts >> a card reference links and leaves trailing punctuation as text
- Location: .werk-heldout/m-18.3.e2e.ts:4:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('link', { name: '#map-ghost', exact: true })
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('link', { name: '#map-ghost', exact: true }) with timeout 5000ms
  - waiting for getByRole('link', { name: '#map-ghost', exact: true })

```

```yaml
- text: not found
```

# Test source

```ts
  1  | import { expect, test } from "@playwright/test";
  2  | import { site } from "./m-lib18.ts";
  3  | 
  4  | test("a card reference links and leaves trailing punctuation as text", async ({ page }) => {
  5  | 	const s = await site([
  6  | 		{ id: "map-ghost", title: "Ghost cards" },
  7  | 		{ id: "host", body: "see map-ghost.\n\nthe word what is plain English\n\nsee #what" },
  8  | 	]);
  9  | 	try {
  10 | 		await page.goto(s.cardUrl("host"));
  11 | 		const ghost = page.getByRole("link", { name: "#map-ghost", exact: true });
> 12 | 		await expect(ghost).toBeVisible();
     |                       ^ Error: expect(locator).toBeVisible() failed
  13 | 		expect(await ghost.evaluate((e) => getComputedStyle(e.querySelector("code") ?? e).fontFamily)).toMatch(/mono/i);
  14 | 		await expect(page.getByText("see #map-ghost.")).toBeVisible();
  15 | 		await expect(ghost).toHaveText("#map-ghost");
  16 | 		const plain = page.getByText("the word what is plain English");
  17 | 		await expect(plain).toBeVisible();
  18 | 		await expect(plain.getByRole("link")).toHaveCount(0);
  19 | 		await expect(page.getByRole("link", { name: "#what", exact: true })).toBeVisible();
  20 | 		await ghost.click();
  21 | 		await expect(page.getByText("Ghost cards").first()).toBeVisible();
  22 | 		expect(page.url()).toContain("map-ghost");
  23 | 	} finally {
  24 | 		s.stop();
  25 | 	}
  26 | });
  27 | 
```