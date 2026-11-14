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

test("14.3 card ids link only when the map can open the card", () =>
  scratch((root) =>
    withHome(async (home) => {
      const probe = document.createElement("div");
      probe.innerHTML = renderMarkdown("See ui-render, #what, what, and map-remove.", { known: new Set(["ui-render", "what"]), href: (id: string) => `#${id}` });
      expect([...probe.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["#ui-render", "#what"]);
      await folder(join(root, "p"), []);
      const dir = join(root, "p");
      expect((await werk(dir, "add", "ui-render", "--title", "Render card")).code).toBe(0);
      expect((await werk(dir, "add", "body-card", "--title", "Body card", "--body", "See ui-render, #what, what, and map-remove.")).code).toBe(0);
      await withServer(dir, home.env, async (s) => {
        const { go } = await open(s.url, home, dir, "Body card");
        await withTab(s.url, async (page) => {
          await go(page);
          const links = page.locator("a:has(code)");
          expect(await links.allTextContents()).toEqual(["#ui-render", "#what"]);
          await links.first().click();
          await page.getByText("Render card").first().waitFor({ timeout: 3000 });
        });
      });
    }),
  ));
