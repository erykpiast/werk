# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: .werk-heldout/hs-18.4.e2e.ts >> references inside headings, fences and URLs never link
- Location: .werk-heldout/hs-18.4.e2e.ts:6:1

# Error details

```
Error: the card page shows the heading

expect(locator).toBeVisible() failed

Locator: getByRole('heading', { name: 'About #map-log' })
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - the card page shows the heading getByRole('heading', { name: 'About #map-log' }) with timeout 5000ms
  - waiting for getByRole('heading', { name: 'About #map-log' })

```

```yaml
- text: not found
```

# Test source

```ts
  1  | import { expect, test } from "@playwright/test";
  2  | import { site } from "./hs-lib18.ts";
  3  | 
  4  | const body = "## About #map-log\n\n```\nmap-log\n```\n\nSee `ui-render` and `run ui-render now` or https://example.com/page#map-log";
  5  | 
  6  | test("references inside headings, fences and URLs never link", async ({ page }) => {
  7  | 	test.setTimeout(30000);
  8  | 	const s = await site([{ id: "map-log" }, { id: "ui-render" }, { id: "host", body }]);
  9  | 	try {
  10 | 		await page.goto(s.cardUrl("host"));
> 11 | 		await expect(page.getByRole("heading", { name: "About #map-log" }), "the card page shows the heading").toBeVisible({ timeout: 5000 });
     |                                                                                                          ^ Error: the card page shows the heading
  12 | 		await expect(page.getByRole("heading").getByRole("link")).toHaveCount(0);
  13 | 		await expect(page.locator("pre").getByRole("link")).toHaveCount(0);
  14 | 		await expect(page.getByRole("link", { name: "#ui-render", exact: true })).toHaveCount(1);
  15 | 		await expect(page.locator("code", { hasText: "run ui-render now" }).getByRole("link")).toHaveCount(0);
  16 | 		await expect(page.getByRole("link", { name: "#map-log" })).toHaveCount(0);
  17 | 	} finally {
  18 | 		s.stop();
  19 | 	}
  20 | });
  21 | 
```