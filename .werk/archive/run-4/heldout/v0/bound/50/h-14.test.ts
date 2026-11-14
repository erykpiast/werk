import { expect, test } from "bun:test";
import { join } from "node:path";
import { addProject, chatSend, folder, scratch, startServer, stopServer, withHome, withTab, werk } from "./h-lib.ts";

const CODE = "function f() {\n    const x = 1;\n\t  return x;\n}";

/** The person has werk serve running on a project with the map's cards and opens its page. */
async function opened<T>(setup: (dir: string) => Promise<void>, body: (tab: import("@playwright/test").Page, page: string) => Promise<T>) {
  return scratch((root) =>
    withHome(async (home) => {
      const dir = join(root, "p");
      await folder(dir);
      await setup(dir);
      const s = await startServer(dir, home.env);
      try {
        const page = await addProject(s.url, home, dir, "p");
        return await withTab(page, (tab) => body(tab, page));
      } finally {
        await stopServer(s);
      }
    }),
  );
}
const ok = async (dir: string, ...args: string[]) => {
  const r = await werk(dir, ...args);
  if (r.code !== 0) throw new Error(`werk ${args.join(" ")} failed: exit ${r.code}: ${r.out}${r.err}`);
};

test("14.2 code fences get colour by tag name, or stay plain", () => {
  const tags = ["ts", "TypeScript", "nosuchlang", ""];
  const body = tags.map((t) => `\`\`\`${t}\n${CODE}\n\`\`\``).join("\n\n");
  return opened(
    (dir) => ok(dir, "add", "fences", "--title", "Fences", "--body", body),
    async (tab) => {
      await tab.getByText("Fences").first().click({ timeout: 3000 });
      const boxes = tab.locator(".code-box");
      await boxes.first().waitFor({ timeout: 3000 });
      expect(await boxes.count()).toBe(4);
      for (let i = 0; i < 4; i++) {
        const box = boxes.nth(i);
        expect(await box.locator("pre").evaluate((el) => getComputedStyle(el).overflowX)).toBe("auto");
        expect(await box.locator("code").innerText()).toBe(CODE);
        expect((await box.locator("[class^=tok-]").count()) > 0).toBe(i < 2);
      }
      await tab.locator("textarea").first().waitFor({ timeout: 3000 });
      await chatSend(tab, "```ts\nconst open = 1;");
      await tab.locator(".code-box", { hasText: "const open = 1;" }).first().waitFor({ timeout: 3000 });
    },
  );
});

test("14.3 card ids link only when the map can open the card", () =>
  opened(
    async (dir) => {
      await ok(dir, "add", "ui-render", "--title", "UI render");
      await ok(dir, "add", "map-remove", "--title", "Map remove");
      // The card was removed from the map.
      await ok(dir, "remove", "map-remove");
      await ok(dir, "add", "refs", "--title", "Refs", "--body", "See ui-render, #what, what, and map-remove.");
    },
    async (tab) => {
      await tab.getByText("Refs").first().click({ timeout: 3000 });
      const link = tab.locator('a[href="#ui-render"] code');
      await link.first().waitFor({ timeout: 3000 });
      expect(await link.first().innerText()).toBe("#ui-render");
      expect(await tab.locator("a code", { hasText: "#what" }).count()).toBe(1);
      expect(await tab.locator("a", { hasText: /^what$/ }).count()).toBe(0);
      expect(await tab.locator("a", { hasText: "map-remove" }).count()).toBe(0);
      await tab.locator('a[href="#ui-render"]').first().click();
      await tab.getByText("UI render").first().waitFor({ timeout: 3000 });
    },
  ));

test("14.5 a tile shows references as text, and chat shows links", () =>
  opened(
    async (dir) => {
      await ok(dir, "add", "ui-render", "--title", "UI render");
      await ok(dir, "add", "ui-reflink", "--title", "Link **ids** like ui-render");
    },
    async (tab) => {
      const tile = tab.locator("[data-card-id=ui-reflink], [data-tile=ui-reflink]").first();
      await tile.waitFor({ timeout: 3000 });
      expect(await tile.locator("strong", { hasText: "ids" }).count()).toBe(1);
      expect(await tile.locator("a").count()).toBe(0);
      expect(await tile.innerText()).toContain("ui-render");
      await tab.locator("textarea").first().waitFor({ timeout: 3000 });
      await chatSend(tab, "Say: Check ui-render.");
      const reply = tab.locator('a[href="#ui-render"]', { hasText: "#ui-render" });
      await reply.first().waitFor({ timeout: 5000 });
    },
  ));
