# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: .werk-heldout/zz-18.5.e2e.ts >> 18.5 a removed card and a discarded ghost stop linking, and a restore brings the link back
- Location: .werk-heldout/zz-18.5.e2e.ts:4:1

# Error details

```
Error: legacy link shows

expect(locator).toBeVisible() failed

Locator: getByRole('link', { name: '#legacy-importer', exact: true }).first()
Expected: visible
Timeout: 3000ms
Error: element(s) not found

Call log:
  - legacy link shows getByRole('link', { name: '#legacy-importer', exact: true }).first() with timeout 3000ms
  - waiting for getByRole('link', { name: '#legacy-importer', exact: true }).first()

```

```yaml
- text: not found
```

```
Error: ghost link shows

expect(locator).toBeVisible() failed

Locator: getByRole('link', { name: '#new-idea', exact: true })
Expected: visible
Timeout: 1000ms
Error: element(s) not found

Call log:
  - ghost link shows getByRole('link', { name: '#new-idea', exact: true }) with timeout 1000ms
  - waiting for getByRole('link', { name: '#new-idea', exact: true })

```

```yaml
- text: not found
```

```
Error: legacy text

expect(locator).toBeVisible() failed

Locator: getByText('#legacy-importer').first()
Expected: visible
Timeout: 3000ms
Error: element(s) not found

Call log:
  - legacy text getByText('#legacy-importer').first() with timeout 3000ms
  - waiting for getByText('#legacy-importer').first()

```

```yaml
- text: not found
```

```
Error: ghost text

expect(locator).toBeVisible() failed

Locator: getByText('#new-idea')
Expected: visible
Timeout: 1000ms
Error: element(s) not found

Call log:
  - ghost text getByText('#new-idea') with timeout 1000ms
  - waiting for getByText('#new-idea')

```

```yaml
- text: not found
```

```
Error: legacy link back

expect(locator).toBeVisible() failed

Locator: getByRole('link', { name: '#legacy-importer', exact: true }).first()
Expected: visible
Timeout: 3000ms
Error: element(s) not found

Call log:
  - legacy link back getByRole('link', { name: '#legacy-importer', exact: true }).first() with timeout 3000ms
  - waiting for getByRole('link', { name: '#legacy-importer', exact: true }).first()

```

```yaml
- text: not found
```

# Test source

```ts
  1  | import { expect, test } from "@playwright/test";
  2  | import { site } from "./zz-lib18.ts";
  3  | 
  4  | test("18.5 a removed card and a discarded ghost stop linking, and a restore brings the link back", async ({ page }) => {
  5  | 	const s = await site([
  6  | 		{ id: "legacy-importer", title: "Legacy importer" },
  7  | 		{ id: "new-idea", title: "New idea", ghost: true },
  8  | 		{ id: "host", body: "see `legacy-importer` and #legacy-importer and #new-idea" },
  9  | 	]);
  10 | 	try {
  11 | 		await page.goto(s.cardUrl("host"));
  12 | 		await expect.soft(page.getByRole("link", { name: "#legacy-importer", exact: true }).first(), "legacy link shows").toBeVisible({ timeout: 3000 });
  13 | 		await expect.soft(page.getByRole("link", { name: "#new-idea", exact: true }), "ghost link shows").toBeVisible({ timeout: 1000 });
  14 | 		const r = s.werk("remove", "legacy-importer", "--actor", "you");
  15 | 		expect(r.code, r.out).toBe(0);
  16 | 		const d = s.werk("discard", "new-idea", "--actor", "you");
  17 | 		expect(d.code, d.out).toBe(0);
  18 | 		await page.goto(s.cardUrl("host"));
  19 | 		await expect.soft(page.getByText("#legacy-importer").first(), "legacy text").toBeVisible({ timeout: 3000 });
  20 | 		await expect.soft(page.getByRole("link", { name: "#legacy-importer", exact: true }), "no legacy link").toHaveCount(0);
  21 | 		await expect.soft(page.getByText("#new-idea"), "ghost text").toBeVisible({ timeout: 1000 });
  22 | 		await expect.soft(page.getByRole("link", { name: "#new-idea", exact: true }), "no ghost link").toHaveCount(0);
  23 | 		const t = s.werk("restore", "legacy-importer", "--actor", "you");
  24 | 		expect(t.code, t.out).toBe(0);
  25 | 		await page.goto(s.cardUrl("host"));
> 26 | 		await expect.soft(page.getByRole("link", { name: "#legacy-importer", exact: true }).first(), "legacy link back").toBeVisible({ timeout: 3000 });
     |                                                                                                                    ^ Error: legacy link back
  27 | 		await expect.soft(page.getByRole("link", { name: "#new-idea", exact: true }), "ghost still no link").toHaveCount(0);
  28 | 	} finally {
  29 | 		s.stop();
  30 | 	}
  31 | });
  32 | 
```