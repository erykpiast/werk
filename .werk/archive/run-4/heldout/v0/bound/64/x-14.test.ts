import { expect, test } from "bun:test";
import { join } from "node:path";
import { addProject, folder, scratch, werk, withHome, withServer, withTab } from "./b-lib.ts";
import { agentEnv } from "./x-lib.ts";

const CODE = "function f() {\n    const x = 1;\n\t  return x;\n}";

/** Opens the card of the project's page: from the home page, the person clicks its tile. */
async function openCard(page: import("@playwright/test").Page, title: string) {
  await page.getByText(title).first().click({ timeout: 3000 });
}

test("14.2 code fences get colour by tag name, or stay plain", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = join(root, "p");
      await folder(dir, []);
      const body = ["ts", "TypeScript", "nosuchlang", ""].map((t) => `\`\`\`${t}\n${CODE}\n\`\`\``).join("\n\n");
      expect((await werk(dir, "add", "fences", "--title", "Fences", "--body", body)).code).toBe(0);
      await withServer(dir, agentEnv(home), async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          await openCard(page, "Fences");
          const boxes = page.locator(".code-box");
          await boxes.first().waitFor({ timeout: 3000 });
          expect(await boxes.count()).toBe(4);
          for (let i = 0; i < 4; i++) {
            const box = boxes.nth(i);
            expect(await box.locator("pre").evaluate((e) => getComputedStyle(e).overflowX)).toBe("auto");
            expect(await box.locator("code").evaluate((e) => (e as HTMLElement).innerText.replaceAll(" ", " "))).toBe(CODE);
            expect(await box.locator("[class^=tok-]").count() > 0).toBe(i < 2);
          }
          expect(await boxes.nth(0).innerText()).toContain("ts");
          expect(await boxes.nth(1).innerText()).toContain("TypeScript");
          expect(await boxes.nth(2).innerText()).toContain("nosuchlang");
          // A chat message that opens a fence and never closes it shows in a box.
          const chat = page.locator("textarea").first();
          await chat.fill("```ts\nconst open = 1;");
          await page.keyboard.press("Enter");
          await page.locator(".code-box", { hasText: "const open = 1;" }).first().waitFor({ timeout: 5000 });
        });
      });
    }),
  ));

test("14.3 card ids link only when the map can open the card", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = join(root, "p");
      await folder(dir, [["ui-render", "Render"], ["map-remove", "Removed"]]);
      const note = await werk(dir, "add", "note", "--title", "Note", "--body", "See ui-render, #what, what, and map-remove.");
      expect(note.code).toBe(0);
      // The card "map-remove" is removed from the map.
      const removed = await werk(dir, "remove", "map-remove");
      expect(removed.code, `werk remove: ${removed.out}${removed.err}`).toBe(0);
      await withServer(dir, agentEnv(home), async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          await openCard(page, "Note");
          const body = page.locator("a", { hasText: "#ui-render" }).first();
          await body.waitFor({ timeout: 3000 });
          expect(await body.evaluate((e) => getComputedStyle(e).fontFamily)).toMatch(/mono/i);
          const what = page.locator("a", { hasText: "#what" }).first();
          expect(await what.evaluate((e) => getComputedStyle(e).fontFamily)).toMatch(/mono/i);
          expect(await page.locator("a", { hasText: /^what$/ }).count()).toBe(0);
          expect(await page.locator("a", { hasText: "map-remove" }).count()).toBe(0);
          await body.click();
          await page.getByText("Render").first().waitFor({ timeout: 3000 });
          expect(page.url()).toContain("ui-render");
        });
      });
    }),
  ));

test("14.5 a tile shows references as text, and chat shows links", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = join(root, "p");
      await folder(dir, [["ui-render", "Render"]]);
      expect((await werk(dir, "add", "ui-reflink", "--title", "Link **ids** like ui-render")).code).toBe(0);
      await withServer(dir, agentEnv(home, "Check ui-render."), async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          const tile = page.locator("[data-card-id=ui-reflink], [data-id=ui-reflink]").first();
          await tile.waitFor({ timeout: 3000 });
          expect(await tile.locator("strong, b").first().innerText()).toBe("ids");
          expect(await tile.locator("a").count()).toBe(0);
          expect(await tile.innerText()).toContain("ui-render");
          await page.locator("textarea").first().fill("hello");
          await page.keyboard.press("Enter");
          const link = page.locator("a", { hasText: "#ui-render" }).first();
          await link.waitFor({ timeout: 5000 });
          expect(await link.getAttribute("href")).toContain("ui-render");
        });
      });
    }),
  ));
