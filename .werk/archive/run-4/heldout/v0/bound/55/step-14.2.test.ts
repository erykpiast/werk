import { expect, test } from "bun:test";
import { join } from "node:path";
import { renderMarkdown } from "../server/render-markdown.ts";
import { addProject, chatSend, folder, scratch, werk, withHome, withServer, withTab } from "./b-lib.ts";

const CODE = "function f() {\n    const x = 1;\n\t  return x;\n}";

/** The person opens the card from the map in the browser. */
async function open(url: string, home: { pick(p: string): void }, dir: string, title: string) {
  const address = await addProject(url, home, dir, "p");
  return { address, go: async (page: import("@playwright/test").Page) => {
    await page.goto(address);
    await page.getByText(title).first().click({ timeout: 3000 });
  } };
}

test("14.2 code fences get colour by tag name, or stay plain", () =>
  scratch((root) =>
    withHome(async (home) => {
      const tags = ["ts", "TypeScript", "nosuchlang", ""];
      const body = tags.map((t) => `\`\`\`${t}\n${CODE}\n\`\`\``).join("\n\n");
      // The renderer, as the page uses it.
      const probe = document.createElement("div");
      probe.innerHTML = renderMarkdown(body);
      const boxes = [...probe.querySelectorAll(".code-box")];
      expect(boxes.length).toBe(4);
      boxes.forEach((box, i) => {
        expect(box.querySelector("pre")?.getAttribute("style") ?? "").toContain("overflow-x:auto");
        expect(box.querySelector("code")?.textContent).toBe(CODE);
        expect(box.querySelectorAll("[class^=tok-]").length > 0).toBe(i < 2);
        if (tags[i]) expect(box.querySelector(".code-tag")?.textContent).toBe(tags[i]);
        else expect(box.querySelector(".code-tag")).toBeNull();
      });
      // The card in the browser.
      await folder(join(root, "p"), []);
      expect((await werk(join(root, "p"), "add", "fences", "--title", "Fence card", "--body", body)).code).toBe(0);
      await withServer(join(root, "p"), home.env, async (s) => {
        const { go } = await open(s.url, home, join(root, "p"), "Fence card");
        await withTab(s.url, async (page) => {
          await go(page);
          const shown = page.locator(".code-box");
          expect(await shown.count()).toBe(4);
          for (let i = 0; i < 4; i++) {
            expect(await shown.nth(i).locator("code").evaluate((e) => (e as HTMLElement).textContent)).toBe(CODE);
            expect((await shown.nth(i).locator("[class^=tok-]").count()) > 0).toBe(i < 2);
          }
          await chatSend(page, "look:\n```ts\nconst a = 1;");
          await page.locator(".chat .code-box").first().waitFor({ timeout: 3000 });
        });
      });
    }),
  ));
