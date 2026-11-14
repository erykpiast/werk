import { expect, test } from "bun:test";
import { chromium } from "@playwright/test";
import { chatExists, werkIn, withServe } from "./bind12-lib.ts";

// Browser tests of the card page and the chat. The page address of a card is not fixed by the product yet,
// so each test opens the home page and looks for the card by its title, as a person would.

const CODE = "function f() {\n    const x = 1;\n\t  return x;\n}";

async function opened<T>(body: (page: import("@playwright/test").Page, url: string, dir: string) => Promise<T>) {
  return withServe({}, async (r) => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(4000);
      return await body(page, r.url, r.dir);
    } finally {
      await browser.close();
    }
  });
}

test("14.2 page: code fences get colour by tag name, or stay plain", () =>
  opened(async (page, url, dir) => {
    const tags = ["ts", "TypeScript", "nosuchlang", ""];
    const body = tags.map((t) => `\`\`\`${t}\n${CODE}\n\`\`\``).join("\n\n");
    expect((await werkIn(dir, "add", "code-card", "--title", "Code card", "--body", body)).code).toBe(0);
    await page.goto(url);
    await page.getByText("Code card").first().click();
    const boxes = page.locator(".code-box");
    await boxes.first().waitFor();
    expect(await boxes.count()).toBe(4);
    for (let i = 0; i < 4; i++) {
      const box = boxes.nth(i);
      expect(await box.locator("pre").evaluate((e) => getComputedStyle(e).overflowX)).toBe("auto");
      expect(await box.locator("code").evaluate((e) => (e as HTMLElement).textContent)).toBe(CODE);
      expect(await box.locator("[class^=tok-]").count() > 0).toBe(i < 2);
      if (tags[i]) expect(await box.locator(".code-tag").textContent()).toBe(tags[i] as string);
    }
    expect(await chatExists({ url } as never)).toBe(true);
  }));

test("14.3 page: card ids link only when the map can open the card", () =>
  opened(async (page, url, dir) => {
    await werkIn(dir, "add", "ui-render", "--title", "Render the UI");
    await werkIn(dir, "add", "see-card", "--title", "See card", "--body", "See ui-render, #what, what, and map-remove.");
    await page.goto(url);
    await page.getByText("See card").first().click();
    const links = page.locator("a code");
    await links.first().waitFor();
    expect(await page.locator("a").allTextContents()).toEqual(expect.arrayContaining(["#ui-render", "#what"]));
    expect(await page.getByText("map-remove").locator("a").count()).toBe(0);
    await page.locator("a", { hasText: "#ui-render" }).click();
    await page.getByText("Render the UI").first().waitFor();
  }));

test("14.5 page: a tile shows references as text, and chat shows links", () =>
  opened(async (page, url, dir) => {
    await werkIn(dir, "add", "ui-render", "--title", "Render the UI");
    await werkIn(dir, "add", "ui-reflink", "--title", "Link **ids** like ui-render");
    await page.goto(url);
    const tile = page.locator("[data-card=ui-reflink], [data-id=ui-reflink], article:has(strong)").first();
    await tile.waitFor();
    expect(await tile.locator("strong").textContent()).toBe("ids");
    expect(await tile.locator("a").count()).toBe(0);
    expect(await tile.textContent()).toContain("ui-render");
    expect(await chatExists({ url } as never)).toBe(true);
  }));
