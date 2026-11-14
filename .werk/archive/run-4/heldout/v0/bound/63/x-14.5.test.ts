import { expect, test } from "bun:test";
import { join } from "node:path";
import { renderMarkdown } from "../server/render-markdown.ts";
import { addProject, chatSend, folder, scratch, werk, withHome, withServer, withTab } from "./x-lib.ts";

const CODE = "function f() {\n    const x = 1;\n\t  return x;\n}";

/** The person opens the card from the map in the browser. */
async function open(url: string, home: { pick(p: string): void }, dir: string, title: string) {
  const address = await addProject(url, home, dir, "p");
  return { address, go: async (page: import("@playwright/test").Page) => {
    await page.goto(address);
    await page.getByText(title).first().click({ timeout: 3000 });
  } };
}

test("14.5 a tile shows references as text, and chat shows links", () =>
  scratch((root) =>
    withHome(async (home) => {
      const tile = document.createElement("div");
      tile.innerHTML = renderMarkdown("Link **ids** like ui-render");
      expect(tile.querySelector("strong")?.textContent).toBe("ids");
      expect(tile.querySelector("a")).toBeNull();
      const dir = join(root, "p");
      await folder(dir, []);
      expect((await werk(dir, "add", "ui-render", "--title", "Render card")).code).toBe(0);
      expect((await werk(dir, "add", "ui-reflink", "--title", "Link **ids** like ui-render")).code).toBe(0);
      await withServer(dir, home.env, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          const t = page.locator("[data-card=ui-reflink], .tile:has-text('Link')").first();
          await t.waitFor({ timeout: 3000 });
          expect(await t.locator("strong").textContent()).toBe("ids");
          expect(await t.locator("a").count()).toBe(0);
          await page.locator(".chat a", { hasText: "#ui-render" }).first().waitFor({ timeout: 3000 });
        });
      });
    }),
  ));
