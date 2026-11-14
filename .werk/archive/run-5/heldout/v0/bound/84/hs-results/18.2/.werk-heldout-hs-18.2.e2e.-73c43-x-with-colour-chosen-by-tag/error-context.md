# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: .werk-heldout/hs-18.2.e2e.ts >> code fences render in a box with colour chosen by tag
- Location: .werk-heldout/hs-18.2.e2e.ts:9:1

# Error details

```
Error: the card page shows three code boxes

expect(locator).toHaveCount(expected) failed

Locator:  locator('pre')
Expected: 3
Received: 1
Timeout:  5000ms

Call log:
  - the card page shows three code boxes locator('pre') with timeout 5000ms
  - waiting for locator('pre')
    14 × locator resolved to 1 element
       - unexpected value "1"

```

# Page snapshot

```yaml
- generic [active] [ref=e1]: not found
```

# Test source

```ts
  1  | import { expect, test } from "@playwright/test";
  2  | import { site } from "./hs-lib18.ts";
  3  | 
  4  | const ts = "function  f(a: number) {\n    if (a) {\n\treturn a  +  1; // a long line that goes on and on and on and on and on and on and on and on and on and on and on and on and on and on and on\n    }\n}";
  5  | const odd = "  alpha\n      beta   gamma\n\tdelta // a long line that goes on and on and on and on and on and on and on and on and on and on and on and on and on and on and on";
  6  | const none = "x = 1\n   y  =   2\n        z = 3 # a long line that goes on and on and on and on and on and on and on and on and on and on and on and on and on and on and on";
  7  | const body = `\`\`\`TS\n${ts}\n\`\`\`\n\n\`\`\`nonsense-lang\n${odd}\n\`\`\`\n\n\`\`\`\n${none}\n\`\`\``;
  8  | 
  9  | test("code fences render in a box with colour chosen by tag", async ({ page }) => {
  10 | 	test.setTimeout(30000);
  11 | 	const s = await site([{ id: "fences", body }]);
  12 | 	try {
  13 | 		await page.goto(s.cardUrl("fences"));
  14 | 		const boxes = page.locator("pre");
> 15 | 		await expect(boxes, "the card page shows three code boxes").toHaveCount(3, { timeout: 5000 });
     |                                                               ^ Error: the card page shows three code boxes
  16 | 		const text = async (i: number) => (await boxes.nth(i).evaluate((el) => (el as HTMLElement).innerText)).replace(/^(TS|nonsense-lang)\n/, "");
  17 | 		// The first box has syntax colour (token elements) and the label TS.
  18 | 		await expect(boxes.nth(0).locator("span")).not.toHaveCount(0);
  19 | 		await expect(page.getByText("TS", { exact: true })).toBeVisible();
  20 | 		await expect(page.getByText("nonsense-lang", { exact: true })).toBeVisible();
  21 | 		// The other two boxes are plain text.
  22 | 		await expect(boxes.nth(1).locator("span")).toHaveCount(0);
  23 | 		await expect(boxes.nth(2).locator("span")).toHaveCount(0);
  24 | 		expect(await text(1)).toContain(odd);
  25 | 		expect(await text(2)).toContain(none);
  26 | 		expect(await text(0)).toContain(ts);
  27 | 		for (let i = 0; i < 3; i++) {
  28 | 			const overflow = await boxes.nth(i).evaluate((el) => getComputedStyle(el).overflowX);
  29 | 			expect(["auto", "scroll"]).toContain(overflow);
  30 | 			expect(await boxes.nth(i).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  31 | 		}
  32 | 	} finally {
  33 | 		s.stop();
  34 | 	}
  35 | });
  36 | 
```