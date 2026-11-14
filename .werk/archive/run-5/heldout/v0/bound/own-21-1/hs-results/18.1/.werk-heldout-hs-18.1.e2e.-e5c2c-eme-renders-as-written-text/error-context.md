# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: .werk-heldout/hs-18.1.e2e.ts >> a link with a script scheme renders as written text
- Location: .werk-heldout/hs-18.1.e2e.ts:4:1

# Error details

```
Error: the card page shows the script link as written text

expect(locator).toBeVisible() failed

Locator: getByText('[click me](javascript:alert(1))')
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - the card page shows the script link as written text getByText('[click me](javascript:alert(1))') with timeout 5000ms
  - waiting for getByText('[click me](javascript:alert(1))')

```

```yaml
- text: not found
```

# Test source

```ts
  1  | import { expect, test } from "@playwright/test";
  2  | import { site } from "./hs-lib18.ts";
  3  | 
  4  | test("a link with a script scheme renders as written text", async ({ page }) => {
  5  | 	test.setTimeout(30000);
  6  | 	const s = await site([{ id: "links", body: "[click me](javascript:alert(1)) and [docs](https://example.com/docs)" }]);
  7  | 	try {
  8  | 		let dialogs = 0;
  9  | 		page.on("dialog", async (d) => {
  10 | 			dialogs++;
  11 | 			await d.dismiss();
  12 | 		});
  13 | 		await page.goto(s.cardUrl("links"));
  14 | 		const written = page.getByText("[click me](javascript:alert(1))");
> 15 | 		await expect(written, "the card page shows the script link as written text").toBeVisible({ timeout: 5000 });
     |                                                                                ^ Error: the card page shows the script link as written text
  16 | 		await expect(page.getByRole("link", { name: "click me" })).toHaveCount(0);
  17 | 		await expect(page.getByRole("link", { name: "docs" })).toHaveAttribute("href", "https://example.com/docs");
  18 | 		await written.click();
  19 | 		expect(dialogs).toBe(0);
  20 | 	} finally {
  21 | 		s.stop();
  22 | 	}
  23 | });
  24 | 
```