import { expect, test } from "bun:test";
import { join } from "node:path";
import { addProject, chatSend, folder, scratch, werk, withHome, withServer, withTab } from "./b-lib.ts";

const CODE = "function f() {\n    const x = 1;\n\t  return x;\n}";

/** The person opens the project's map in the browser and then the card by its title. */
async function openCard(page: import("@playwright/test").Page, address: string, title: string) {
  await page.goto(address);
  await page.getByText(title).first().click({ timeout: 3000 });
}

test("14.2 code fences get colour by tag name, or stay plain", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = join(root, "p");
      await folder(dir, []);
      const tags = ["ts", "TypeScript", "nosuchlang", ""];
      const body = tags.map((t) => `\`\`\`${t}\n${CODE}\n\`\`\``).join("\n\n");
      expect((await werk(dir, "add", "fences", "--title", "Fences card", "--body", body)).code).toBe(0);
      await withServer(dir, home.env, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(s.url, async (page) => {
          await openCard(page, address, "Fences card");
          const boxes = page.locator(".code-box");
          await boxes.first().waitFor({ timeout: 3000 });
          expect(await boxes.count()).toBe(4);
          for (let i = 0; i < 4; i++) {
            const box = boxes.nth(i);
            expect(await box.locator("pre").evaluate((e) => getComputedStyle(e).overflowX)).toBe("auto");
            expect(await box.locator("code").evaluate((e) => (e as HTMLElement).textContent)).toBe(CODE);
            const tag = tags[i] as string;
            if (tag) expect(await box.locator(".code-tag").textContent()).toBe(tag);
            else expect(await box.locator(".code-tag").count()).toBe(0);
            expect((await box.locator("[class^=tok-]").count()) > 0).toBe(i < 2);
          }
          await chatSend(page, "look:\n```ts\nconst a = 1;");
          await page.locator(".code-box", { hasText: "const a = 1;" }).first().waitFor({ timeout: 3000 });
        });
      });
    }),
  ));

test("14.3 card ids link only when the map can open the card", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = join(root, "p");
      await folder(dir, []);
      expect((await werk(dir, "add", "ui-render", "--title", "Render card")).code).toBe(0);
      expect((await werk(dir, "add", "map-remove", "--title", "Removed card")).code).toBe(0);
      expect((await werk(dir, "add", "body-card", "--title", "Body card", "--body", "See ui-render, #what, what, and map-remove.")).code).toBe(0);
      await withServer(dir, home.env, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(s.url, async (page) => {
          await openCard(page, address, "Body card");
          const links = page.locator("a:has(code)");
          await links.first().waitFor({ timeout: 3000 });
          expect(await links.allTextContents()).toEqual(["#ui-render", "#what"]);
          await links.first().click();
          await page.getByText("Render card").first().waitFor({ timeout: 3000 });
        });
      });
    }),
  ));

test("14.5 a tile shows references as text, and chat shows links", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = join(root, "p");
      await folder(dir, []);
      expect((await werk(dir, "add", "ui-render", "--title", "Render card")).code).toBe(0);
      expect((await werk(dir, "add", "ui-reflink", "--title", "Link **ids** like ui-render")).code).toBe(0);
      await withServer(dir, home.env, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(s.url, async (page) => {
          await page.goto(address);
          const bold = page.locator("strong, b").filter({ hasText: /^ids$/ });
          await bold.first().waitFor({ timeout: 3000 });
          const tile = page.locator("li, article, section, div", { has: bold }).last();
          expect(await tile.locator("strong, b").allTextContents()).toEqual(["ids"]);
          expect(await tile.locator("a").count()).toBe(0);
          expect(await tile.textContent()).toContain("ui-render");
          // The agent's reply "Check ui-render." appears in the chat pane.
          await chatSend(page, "Say: Check ui-render.");
          await page.locator("a[href='#ui-render']").first().waitFor({ timeout: 3000 });
          expect(await page.locator("a[href='#ui-render']").first().textContent()).toBe("#ui-render");
        });
      });
    }),
  ));
