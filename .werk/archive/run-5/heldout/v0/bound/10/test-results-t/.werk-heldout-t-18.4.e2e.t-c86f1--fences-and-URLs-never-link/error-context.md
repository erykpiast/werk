# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: .werk-heldout/t-18.4.e2e.ts >> references inside headings, fences and URLs never link
- Location: .werk-heldout/t-18.4.e2e.ts:6:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('heading', { name: 'About #map-log' })
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('heading', { name: 'About #map-log' }) with timeout 5000ms
  - waiting for getByRole('heading', { name: 'About #map-log' })

```

```yaml
- text: not found
```

# Test source

```ts
  1  | import { expect, test } from "@playwright/test";
  2  | import { site } from "./t-lib18.ts";
  3  | 
  4  | const body = "## About #map-log\n\n```\nmap-log\n```\n\n`ui-render` and `run ui-render now` and https://example.com/page#map-log";
  5  | 
  6  | test("references inside headings, fences and URLs never link", async ({ page }) => {
  7  | 	const s = await site([{ id: "map-log" }, { id: "ui-render" }, { id: "host", body }]);
  8  | 	try {
  9  | 		await page.goto(s.cardUrl("host"));
  10 | 		const heading = page.getByRole("heading", { name: "About #map-log" });
> 11 | 		await expect(heading).toBeVisible();
     |                         ^ Error: expect(locator).toBeVisible() failed
  12 | 		await expect(heading.getByRole("link")).toHaveCount(0);
  13 | 		const fence = page.locator("pre");
  14 | 		await expect(fence).toHaveText("map-log");
  15 | 		await expect(fence.getByRole("link")).toHaveCount(0);
  16 | 		await expect(page.getByRole("link", { name: "#ui-render", exact: true })).toBeVisible();
  17 | 		const command = page.locator("code", { hasText: "run ui-render now" });
  18 | 		await expect(command).toBeVisible();
  19 | 		await expect(command.getByRole("link")).toHaveCount(0);
  20 | 		const address = page.getByText("https://example.com/page#map-log");
  21 | 		await expect(address).toBeVisible();
  22 | 		await expect(address.getByRole("link", { name: "#map-log" })).toHaveCount(0);
  23 | 	} finally {
  24 | 		s.stop();
  25 | 	}
  26 | });
  27 | 
```