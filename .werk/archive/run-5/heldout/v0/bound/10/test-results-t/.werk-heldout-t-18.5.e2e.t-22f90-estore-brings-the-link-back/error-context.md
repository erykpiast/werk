# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: .werk-heldout/t-18.5.e2e.ts >> a removed card and a discarded ghost stop linking, and a restore brings the link back
- Location: .werk-heldout/t-18.5.e2e.ts:4:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('link', { name: '#legacy-importer', exact: true })
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('link', { name: '#legacy-importer', exact: true }) with timeout 5000ms
  - waiting for getByRole('link', { name: '#legacy-importer', exact: true })

```

```yaml
- text: not found
```

# Test source

```ts
  1  | import { expect, test } from "@playwright/test";
  2  | import { site } from "./t-lib18.ts";
  3  | 
  4  | test("a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({ page }) => {
  5  | 	const s = await site([{ id: "legacy-importer" }, { id: "host", body: "see #legacy-importer and #new-idea" }]);
  6  | 	try {
  7  | 		if (s.werk("add", "new-idea", "--title", "A new idea").code !== 0) throw new Error("propose the ghost new-idea");
  8  | 		await page.goto(s.cardUrl("host"));
> 9  | 		await expect(page.getByRole("link", { name: "#legacy-importer", exact: true })).toBeVisible();
     |                                                                                   ^ Error: expect(locator).toBeVisible() failed
  10 | 		await expect(page.getByRole("link", { name: "#new-idea", exact: true })).toBeVisible();
  11 | 		// The person removes the real card and discards the ghost.
  12 | 		expect(s.werk("remove", "legacy-importer", "--actor", "you").code).toBe(0);
  13 | 		expect(s.werk("discard", "new-idea").code).toBe(0);
  14 | 		await page.goto(s.cardUrl("host"));
  15 | 		await expect(page.getByText("#legacy-importer")).toBeVisible();
  16 | 		await expect(page.getByRole("link", { name: "#legacy-importer", exact: true })).toHaveCount(0);
  17 | 		await expect(page.getByText("#new-idea")).toBeVisible();
  18 | 		await expect(page.getByRole("link", { name: "#new-idea", exact: true })).toHaveCount(0);
  19 | 		expect(s.werk("restore", "legacy-importer", "--actor", "you").code).toBe(0);
  20 | 		await page.goto(s.cardUrl("host"));
  21 | 		await expect(page.getByRole("link", { name: "#legacy-importer", exact: true })).toBeVisible();
  22 | 		await expect(page.getByRole("link", { name: "#new-idea", exact: true })).toHaveCount(0);
  23 | 	} finally {
  24 | 		s.stop();
  25 | 	}
  26 | });
  27 | 
```