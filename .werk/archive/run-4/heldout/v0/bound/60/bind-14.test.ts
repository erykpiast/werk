import { expect, test } from "bun:test";
import { MAIN, startServe, stop, werkIn, withMap, withTab } from "./bind-serve.ts";

const CODE = "function f() {\n    const x = 1;\n\t  return x;\n}";

async function add(dir: string, id: string, title: string, body = "") {
  const r = await werkIn(dir, "add", id, "--title", title, "--why", "why", "--body", body);
  expect(r.code).toBe(0);
}

/** The person opens the card from the map; fails while the page shows no card. */
async function openCard(page: import("@playwright/test").Page, id: string, title: string) {
  await page.getByText(title).first().click({ timeout: 3000 });
  await page.waitForURL(new RegExp(id), { timeout: 3000 });
}

test("14.2 code fences get colour by tag name, or stay plain", () =>
  withMap(async (dir) => {
    const tags = ["ts", "TypeScript", "nosuchlang", ""];
    await add(dir, "fences", "Fence card", tags.map((t) => `\`\`\`${t}\n${CODE}\n\`\`\``).join("\n\n"));
    const run = await startServe(MAIN, dir);
    try {
      await withTab(run.url, async (page) => {
        await openCard(page, "fences", "Fence card");
        const boxes = page.locator(".code-box");
        expect(await boxes.count()).toBe(4);
        for (let i = 0; i < 4; i++) {
          const box = boxes.nth(i);
          expect(await box.locator("pre").evaluate((e) => getComputedStyle(e).overflowX)).toBe("auto");
          expect(await box.locator("code").evaluate((e) => (e as HTMLElement).textContent)).toBe(CODE);
          expect((await box.locator("[class^=tok-]").count()) > 0).toBe(i < 2);
          if (tags[i]) expect(await box.locator(".code-tag").textContent()).toBe(tags[i]);
          else expect(await box.locator(".code-tag").count()).toBe(0);
        }
        await page.locator("textarea").first().fill("look:\n```ts\nconst a = 1;", { timeout: 3000 });
        await page.keyboard.press("Enter");
        await page.locator(".chat .code-box").first().waitFor({ timeout: 3000 });
      });
    } finally {
      await stop(run);
    }
  }));

test("14.3 card ids link only when the map can open the card", () =>
  withMap(async (dir) => {
    await add(dir, "ui-render", "Render card");
    await add(dir, "body-card", "Body card", "See ui-render, #what, what, and map-remove.");
    const run = await startServe(MAIN, dir);
    try {
      await withTab(run.url, async (page) => {
        await openCard(page, "body-card", "Body card");
        const links = page.locator("a:has(code)");
        expect(await links.allTextContents()).toEqual(["#ui-render", "#what"]);
        const text = await page.locator("main, body").first().innerText();
        expect(text).toContain("See #ui-render, #what, what, and map-remove.");
        await links.first().click();
        await page.waitForURL(/ui-render/, { timeout: 3000 });
        await page.getByText("Render card").first().waitFor({ timeout: 3000 });
      });
    } finally {
      await stop(run);
    }
  }));

test("14.5 a tile shows references as text, and chat shows links", () =>
  withMap(async (dir) => {
    await add(dir, "ui-render", "Render card");
    await add(dir, "ui-reflink", "Link **ids** like ui-render");
    const run = await startServe(MAIN, dir);
    try {
      await withTab(run.url, async (page) => {
        const tile = page.locator("[data-card=ui-reflink], .tile:has-text('Link')").first();
        await tile.waitFor({ timeout: 3000 });
        expect(await tile.locator("strong").textContent()).toBe("ids");
        expect(await tile.locator("a").count()).toBe(0);
        expect(await tile.innerText()).toContain("ui-render");
        // A chat reply from the agent says "Check ui-render."
        await page.locator(".chat a", { hasText: "#ui-render" }).first().waitFor({ timeout: 3000 });
      });
    } finally {
      await stop(run);
    }
  }));
