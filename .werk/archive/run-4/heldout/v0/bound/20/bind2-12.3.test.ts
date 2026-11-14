import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addProject, chatSend, fakeAgent, tokenOf, until, withAppCopy, withHome, withMap, withServer, withTab } from "./bind2-lib.ts";

test("12.3 an edit to a route is live without a restart", () =>
  withAppCopy((app) =>
    withMap((dir) =>
      withHome(async (home) => {
        const agent = fakeAgent(dir, { chat: { replies: [[{ event: { type: "result" } }]] } });
        await withServer(dir, { ...home.env, ...agent.env, WERK_DEV: "1" }, async (s) => {
          const port = new URL(s.url).port;
          const address = await addProject(s.url, home, dir, "p");
          const token = await tokenOf(s.url);
          await withTab(address, async (page) => {
            // The chat agent is in the middle of a turn.
            await chatSend(page, "work on this");
            const routes = join(app, "server/serve/routes.ts");
            writeFileSync(routes, readFileSync(routes, "utf8").replace("<title>werk</title>", "<title>edited</title>"));
            const html = await until(async () => (await fetch(s.url)).text(), (t) => t.includes("<title>edited</title>"));
            expect(new URL(s.url).port).toBe(port);
            expect(html).toContain(token);
            // The turn ends normally: the agent reply is on screen and no error shows.
            await page.getByText("work on this").first().waitFor({ timeout: 5000 });
            expect(await page.locator("body").innerText()).not.toMatch(/error|died|dead/i);
          });
        }, join(app, "server/cli/main.ts"));
      }),
    ),
  ));
