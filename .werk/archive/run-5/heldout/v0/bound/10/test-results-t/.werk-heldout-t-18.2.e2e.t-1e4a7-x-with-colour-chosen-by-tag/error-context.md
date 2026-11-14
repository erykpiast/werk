# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: .werk-heldout/t-18.2.e2e.ts >> code fences render in a box with colour chosen by tag
- Location: .werk-heldout/t-18.2.e2e.ts:9:1

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  locator('pre')
Expected: 3
Received: 1
Timeout:  5000ms

Call log:
  - Expect "toHaveCount" locator('pre') with timeout 5000ms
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
  2  | import { site } from "./t-lib18.ts";
  3  | 
  4  | const TS = "function f() {\n    const x = 1;   // a long line that goes on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on\n      return x;\n}";
  5  | const ODD = "  def odd():\n\t\tkeep   this\n      indentation = True";
  6  | const PLAIN = "line one\n   line two indented\n         line three";
  7  | const body = `Intro\n\n\`\`\`TS\n${TS}\n\`\`\`\n\n\`\`\`nonsense-lang\n${ODD}\n\`\`\`\n\n\`\`\`\n${PLAIN}\n\`\`\``;
  8  | 
  9  | test("code fences render in a box with colour chosen by tag", async ({ page }) => {
  10 | 	const s = await site([{ id: "fences", body }]);
  11 | 	try {
  12 | 		await page.goto(s.cardUrl("fences"));
  13 | 		const boxes = page.locator("pre");
> 14 | 		await expect(boxes).toHaveCount(3);
     |                       ^ Error: expect(locator).toHaveCount(expected) failed
  15 | 		const texts = await boxes.allInnerTexts();
  16 | 		expect(texts[0]).toBe(TS);
  17 | 		expect(texts[1]).toBe(ODD);
  18 | 		expect(texts[2]).toBe(PLAIN);
  19 | 		// The first block has syntax colour: more than one colour among its tokens.
  20 | 		const colours = await boxes.nth(0).locator("*").evaluateAll((els) => new Set(els.map((e) => getComputedStyle(e).color)).size);
  21 | 		expect(colours).toBeGreaterThan(1);
  22 | 		for (const i of [1, 2]) {
  23 | 			const plain = await boxes.nth(i).locator("*").evaluateAll((els) => new Set(els.map((e) => getComputedStyle(e).color)).size);
  24 | 			expect(plain).toBe(1);
  25 | 		}
  26 | 		const box = (i: number) => boxes.nth(i).locator("xpath=..");
  27 | 		await expect(box(0)).toContainText("TS");
  28 | 		await expect(box(1)).toContainText("nonsense-lang");
  29 | 		expect((await box(2).innerText()).trim()).toBe(PLAIN.trim());
  30 | 		// A long line scrolls sideways.
  31 | 		for (const i of [0, 1, 2]) {
  32 | 			const overflow = await boxes.nth(i).evaluate((e) => getComputedStyle(e).overflowX);
  33 | 			expect(["auto", "scroll"]).toContain(overflow);
  34 | 		}
  35 | 		const scrolls = await boxes.nth(0).evaluate((e) => e.scrollWidth > e.clientWidth);
  36 | 		expect(scrolls).toBe(true);
  37 | 	} finally {
  38 | 		s.stop();
  39 | 	}
  40 | });
  41 | 
```