import { expect, test } from "bun:test";
import { addProject, card, chatSend, fakeAgent, withHome, withMap, withServer, withTab } from "./g-lib.ts";

const reply = (text: string) => [
  { event: { type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } } },
  { event: { type: "result", subtype: "success", is_error: false, result: text } },
];

test("14.5 a tile shows references as text, and chat shows links", () =>
  withMap(async (dir) => {
    await card(dir, "ui-render", "Render the page");
    await card(dir, "ui-reflink", "Link **ids** like ui-render");
    const agent = fakeAgent(dir, { chat: { replies: [reply("Check ui-render.")] } });
    await withHome((home) =>
      withServer(dir, { ...home.env, ...agent.env }, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          const tile = page.locator("*", { has: page.locator("strong", { hasText: /^ids$/ }) }).filter({ hasText: "like ui-render" }).last();
          await tile.waitFor({ timeout: 3000 });
          expect(await tile.locator("a").count()).toBe(0);
          await chatSend(page, "which card renders?");
          await page.locator("a", { hasText: /^#ui-render$/ }).first().waitFor({ timeout: 5000 });
        });
      }),
    );
  }));
