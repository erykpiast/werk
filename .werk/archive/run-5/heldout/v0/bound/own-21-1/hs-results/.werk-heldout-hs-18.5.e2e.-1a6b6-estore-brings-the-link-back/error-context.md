# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: .werk-heldout/hs-18.5.e2e.ts >> a removed card and a discarded ghost stop linking, and a restore brings the link back
- Location: .werk-heldout/hs-18.5.e2e.ts:4:1

# Error details

```
Error: the card page shows #legacy-importer as a link

expect(locator).toBeVisible() failed

Locator: getByRole('link', { name: '#legacy-importer', exact: true })
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - the card page shows #legacy-importer as a link getByRole('link', { name: '#legacy-importer', exact: true }) with timeout 5000ms
  - waiting for getByRole('link', { name: '#legacy-importer', exact: true })

```

```yaml
- text: not found
```

# Test source

```ts
  1  | import { expect, test } from "@playwright/test";
  2  | import { site } from "./hs-lib18.ts";
  3  | 
  4  | test("a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({ page }) => {
  5  | 	test.setTimeout(40000);
  6  | 	const s = await site([
  7  | 		{ id: "legacy-importer" },
  8  | 		{ id: "new-idea", ghost: true },
  9  | 		{ id: "host", body: "Mentions #legacy-importer and #new-idea here." },
  10 | 	]);
  11 | 	try {
  12 | 		await page.goto(s.cardUrl("host"));
  13 | 		const legacy = page.getByRole("link", { name: "#legacy-importer", exact: true });
  14 | 		const idea = page.getByRole("link", { name: "#new-idea", exact: true });
> 15 | 		await expect(legacy, "the card page shows #legacy-importer as a link").toBeVisible({ timeout: 5000 });
     |                                                                          ^ Error: the card page shows #legacy-importer as a link
  16 | 		await expect(idea).toBeVisible();
  17 | 		expect(s.werk("remove", "legacy-importer", "--actor", "you").code).toBe(0);
  18 | 		expect(s.werk("discard", "new-idea").code).toBe(0);
  19 | 		await expect(legacy).toHaveCount(0);
  20 | 		await expect(idea).toHaveCount(0);
  21 | 		await expect(page.getByText("#legacy-importer")).toBeVisible();
  22 | 		await expect(page.getByText("#new-idea")).toBeVisible();
  23 | 		expect(s.werk("restore", "legacy-importer").code).toBe(0);
  24 | 		await expect(legacy).toBeVisible();
  25 | 		await expect(idea).toHaveCount(0);
  26 | 	} finally {
  27 | 		s.stop();
  28 | 	}
  29 | });
  30 | 
```