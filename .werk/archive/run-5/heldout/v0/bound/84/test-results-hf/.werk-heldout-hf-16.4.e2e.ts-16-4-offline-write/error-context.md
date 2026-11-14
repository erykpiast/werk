# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: .werk-heldout/hf-16.4.e2e.ts >> 16.4 offline write
- Location: .werk-heldout/hf-16.4.e2e.ts:6:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('Title of first').first()
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByText('Title of first').first() with timeout 5000ms
  - waiting for getByText('Title of first').first()

```

```yaml
- text: werk
```

# Test source

```ts
  1  | // 16.4: a write made while the server was down shows after the server restarts.
  2  | import { expect, test } from "@playwright/test";
  3  | import { serve } from "./hf-lib.ts";
  4  | import { site } from "./hf-site.ts";
  5  | 
  6  | test("16.4 offline write", async ({ page }) => {
  7  | 	const a = await site([{ id: "first" }], "alpha");
  8  | 	let s2: Awaited<ReturnType<typeof serve>> | undefined;
  9  | 	try {
  10 | 		await page.goto(a.url);
> 11 | 		await expect(page.getByText("Title of first").first()).toBeVisible({ timeout: 5000 });
     |                                                          ^ Error: expect(locator).toBeVisible() failed
  12 | 		const port = a.s.port;
  13 | 		a.stop();
  14 | 		await new Promise((r) => setTimeout(r, 500));
  15 | 		expect(a.p.werk("add", "offline", "--title", "Added offline").code).toBe(0);
  16 | 		// The server starts again on the same port, so the open tab reconnects to it.
  17 | 		s2 = await serve(a.p.dir, a.p.env, {}, port);
  18 | 		await expect(page.getByText("Added offline").first()).toBeVisible({ timeout: 15000 });
  19 | 		let reads = 0;
  20 | 		page.on("request", () => reads++);
  21 | 		await page.waitForTimeout(1500);
  22 | 		expect(reads).toBe(0);
  23 | 	} finally {
  24 | 		a.stop();
  25 | 		s2?.stop();
  26 | 	}
  27 | });
  28 | 
```