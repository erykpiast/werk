import { expect, test } from "bun:test";
import { addProject, card, chatSend, fakeAgent, withHome, withMap, withServer, withTab } from "./bind2-lib.ts";

test("14.5 a tile shows references as text, and chat shows links", () =>
  withMap((dir) =>
    withHome(async (home) => {
      await card(dir, "ui-render", "Render markdown");
      await card(dir, "ui-reflink", "Link **ids** like ui-render");
      const reply = { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Check ui-render." }] } };
      const agent = fakeAgent(dir, { chat: { replies: [[{ event: reply }, { event: { type: "result" } }]] } });
      await withServer(dir, { ...home.env, ...agent.env }, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          const tile = page.locator("[data-card=ui-reflink], .tile:has-text('Link')").first();
          await tile.waitFor({ timeout: 3000 });
          expect(await tile.locator("strong, b").first().innerText()).toBe("ids");
          expect(await tile.locator("a").count()).toBe(0);
          expect(await tile.innerText()).toContain("ui-render");
          await chatSend(page, "check please");
          const link = page.locator("a:has-text('#ui-render')").last();
          await link.waitFor({ timeout: 5000 });
          expect(await link.getAttribute("href")).toContain("ui-render");
        });
      });
    }),
  ));
