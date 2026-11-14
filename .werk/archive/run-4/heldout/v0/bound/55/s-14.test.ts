import { expect, test } from "bun:test";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { addProject, chatSend, folder, scratch, werk, withHome, withServer, withTab } from "./b-lib.ts";

const CODE = "function f() {\n    const x = 1;\n\t  return x;\n}";
const must = async (what: string, p: Promise<{ out: string; err: string; code: number }>) => {
  const r = await p;
  if (r.code !== 0) throw new Error(`${what}: exit ${r.code}: ${r.out}${r.err}`);
};
const card = async (dir: string, id: string, title: string, ...extra: string[]) => {
  await must(`add ${id}`, werk(dir, "add", id, "--title", title, ...extra));
  await must(`accept ${id}`, werk(dir, "accept", id, "--actor", "you"));
};
const composer = async (page: Page, text: string) => {
  const box = page.locator("textarea").first();
  await box.waitFor({ timeout: 3000 });
  await box.fill(text);
  await page.keyboard.press("Enter");
};
void chatSend;

test("14.2 code fences get colour by tag name, or stay plain", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = join(root, "p");
      await folder(dir, []);
      const tags = ["ts", "TypeScript", "nosuchlang", ""];
      await card(dir, "fences", "Fence card", "--body", tags.map((t) => `\`\`\`${t}\n${CODE}\n\`\`\``).join("\n\n"));
      await withServer(dir, home.env, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          await page.getByText("Fence card").first().click({ timeout: 3000 });
          const boxes = page.locator(".code-box");
          await boxes.first().waitFor({ timeout: 3000 });
          expect(await boxes.count()).toBe(4);
          for (let i = 0; i < 4; i++) {
            const box = boxes.nth(i);
            expect(await box.locator("pre").evaluate((e) => getComputedStyle(e).overflowX)).toBe("auto");
            expect(await box.locator("code").evaluate((e) => (e as HTMLElement).textContent)).toBe(CODE);
            expect((await box.locator("[class^=tok-]").count()) > 0).toBe(i < 2);
            if (tags[i]) expect(await box.locator(".code-tag").textContent()).toBe(tags[i]);
          }
          await composer(page, "look:\n```ts\nconst a = 1;");
          await page.locator(".chat .code-box").first().waitFor({ timeout: 3000 });
        });
      });
    }),
  ));

test("14.3 card ids link only when the map can open the card", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = join(root, "p");
      await folder(dir, []);
      await card(dir, "ui-render", "UI render");
      await card(dir, "what-card", "Something");
      await card(dir, "map-remove", "To remove");
      await must("the card cannot be removed", werk(dir, "remove", "map-remove", "--actor", "you"));
      await card(dir, "host", "Host card", "--body", "See ui-render, #what, what, and map-remove.");
      await withServer(dir, home.env, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          await page.getByText("Host card").first().click({ timeout: 3000 });
          const body = page.locator("main, .card-body, article").first();
          await body.waitFor({ timeout: 3000 });
          const link = body.locator("a", { hasText: "#ui-render" });
          expect(await link.locator("xpath=self::*[self::code or .//code] | ../self::code").count()).toBeGreaterThan(0);
          expect(await body.locator("a", { hasText: "#what" }).count()).toBe(1);
          expect(await body.locator("a", { hasText: /^what$/ }).count()).toBe(0);
          expect(await body.locator("a", { hasText: "map-remove" }).count()).toBe(0);
          await link.click();
          await page.getByRole("heading", { name: /UI render/ }).waitFor({ timeout: 3000 });
        });
      });
    }),
  ));

test("14.5 a tile shows references as text, and chat shows links", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = join(root, "p");
      await folder(dir, []);
      await card(dir, "ui-render", "UI render");
      await card(dir, "ui-reflink", "Link **ids** like ui-render");
      await withServer(dir, home.env, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          const tile = page.locator("[data-card-id='ui-reflink'], .tile:has(strong:text('ids'))").first();
          await tile.waitFor({ timeout: 3000 });
          expect(await tile.locator("strong").textContent()).toBe("ids");
          expect(await tile.locator("a").count()).toBe(0);
          expect(await tile.textContent()).toContain("ui-render");
          await composer(page, "say: Check ui-render.");
          const reply = page.locator(".chat a", { hasText: "#ui-render" });
          await reply.first().waitFor({ timeout: 5000 });
        });
      });
    }),
  ));
