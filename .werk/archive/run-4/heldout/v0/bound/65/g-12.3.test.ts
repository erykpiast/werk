import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addProject, chatSend, DONE, fakeAgent, tokenOf, until, withAppCopy, withHome, withMap, withServer, withTab } from "./g-lib.ts";

const portOf = (url: string) => new URL(url).port;
const listener = (url: string) => Bun.spawnSync(["lsof", "-ti", `tcp:${portOf(url)}`, "-sTCP:LISTEN"]).stdout.toString().trim();

test("12.3 an edit to a route is live without a restart", () =>
  withAppCopy((app) =>
    withMap((dir) =>
      withHome(async (home) => {
        const agent = fakeAgent(dir, { chat: { replies: [DONE] } });
        await withServer(dir, { ...home.env, ...agent.env, WERK_DEV: "1" }, async (s) => {
          const port = portOf(s.url);
          const pid = listener(s.url);
          const address = await addProject(s.url, home, dir, "p");
          const token = await tokenOf(s.url);
          await withTab(address, async (page) => {
            // The chat agent is in the middle of a turn.
            await chatSend(page, "work on this");
            // An agent edits a route handler so that it gives a new answer.
            const routes = join(app, "server/serve/routes.ts");
            const source = readFileSync(routes, "utf8");
            const patched = source.replace("<title>werk</title>", "<title>edited</title>");
            if (patched === source) throw new Error("binder error: the title was not found to patch");
            writeFileSync(routes, patched);
            const html = await until(async () => (await fetch(s.url)).text(), (t) => t.includes("<title>edited</title>"));
            expect(portOf(s.url)).toBe(port);
            expect(listener(s.url)).toBe(pid);
            expect(html).toContain(token);
            // The turn ends normally: no error shows.
            await page.getByText("work on this").first().waitFor({ timeout: 5000 });
            expect(await page.locator("body").innerText()).not.toMatch(/error|died|dead/i);
          });
        }, join(app, "server/cli/main.ts"));
      }),
    ),
  ));
