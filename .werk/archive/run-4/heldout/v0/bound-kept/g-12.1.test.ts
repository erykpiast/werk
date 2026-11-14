import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addProject, chatSend, DONE, fakeAgent, withAppCopy, withHome, withMap, withServer, withTab } from "./g-lib.ts";

test("12.1 a failing request does not stop the server", () =>
  withAppCopy((app) =>
    withMap((dir) =>
      withHome(async (home) => {
        // One route is made to fail on a request.
        const routes = join(app, "server/serve/routes.ts");
        const source = readFileSync(routes, "utf8");
        const patched = source.replace('if (path === "/api/ping")', 'if (path === "/api/boom") throw new Error("boom");\n    if (path === "/api/ping")');
        if (patched === source) throw new Error("binder error: the ping route was not found to patch");
        writeFileSync(routes, patched);
        const agent = fakeAgent(dir, { chat: { replies: [DONE] } });
        await withServer(dir, { ...home.env, ...agent.env }, async (s) => {
          const address = await addProject(s.url, home, dir, "p");
          await withTab(address, async (page) => {
            // The live agent conversation is on screen.
            await chatSend(page, "hello agent");
            await page.getByText("hello agent").first().waitFor({ timeout: 5000 });
            const bad = await fetch(`${s.url}/api/boom`);
            expect(bad.status).toBe(500);
            await page.reload();
            expect(await page.locator("body").innerText()).not.toMatch(/server error/i);
            await page.getByText("hello agent").first().waitFor({ timeout: 5000 });
          });
        }, join(app, "server/cli/main.ts"));
      }),
    ),
  ));
