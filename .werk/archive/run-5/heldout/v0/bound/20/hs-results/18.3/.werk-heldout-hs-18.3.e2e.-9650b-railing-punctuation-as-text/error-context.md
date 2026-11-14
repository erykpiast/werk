# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: .werk-heldout/hs-18.3.e2e.ts >> a card reference links and leaves trailing punctuation as text
- Location: .werk-heldout/hs-18.3.e2e.ts:4:1

# Error details

```
Error: the card page shows #map-ghost as a link

expect(locator).toBeVisible() failed

Locator: getByRole('link', { name: '#map-ghost', exact: true })
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - the card page shows #map-ghost as a link getByRole('link', { name: '#map-ghost', exact: true }) with timeout 5000ms
  - waiting for getByRole('link', { name: '#map-ghost', exact: true })

```

```yaml
- text: not found
```

# Test source

```ts
  1  | import { expect, test } from "@playwright/test";
  2  | import { site } from "./hs-lib18.ts";
  3  | 
  4  | test("a card reference links and leaves trailing punctuation as text", async ({ page }) => {
  5  | 	test.setTimeout(30000);
  6  | 	const s = await site([
  7  | 		{ id: "map-ghost", title: "The ghost card" },
  8  | 		{ id: "host", body: "see map-ghost. The word what is plain English. And see #what" },
  9  | 	]);
  10 | 	try {
  11 | 		await page.goto(s.cardUrl("host"));
  12 | 		const ghost = page.getByRole("link", { name: "#map-ghost", exact: true });
> 13 | 		await expect(ghost, "the card page shows #map-ghost as a link").toBeVisible({ timeout: 5000 });
     |                                                                   ^ Error: the card page shows #map-ghost as a link
  14 | 		expect(await ghost.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/mono|courier|consolas/i);
  15 | 		await expect(page.getByText("see #map-ghost.", { exact: false })).toBeVisible();
  16 | 		await expect(page.getByRole("link", { name: "what", exact: true })).toHaveCount(0);
  17 | 		await expect(page.getByRole("link", { name: "#what", exact: true })).toBeVisible();
  18 | 		await ghost.click();
  19 | 		await expect(page).toHaveURL(/map-ghost/);
  20 | 	} finally {
  21 | 		s.stop();
  22 | 	}
  23 | });
  24 | 
```