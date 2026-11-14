import { expect, test } from "bun:test";
import { join } from "node:path";
import { addProject, folder, scratch, until, withAppCopy, withHome, withServer, withTab } from "./b-lib.ts";
import { editSource, sendChat } from "./v-lib.ts";

test("12.1 a failing request does not stop the server", () =>
  withAppCopy((app) =>
    scratch((root) =>
      withHome(async (home) => {
        const dir = join(root, "p");
        await folder(dir, [["first-card", "First card"]]);
        await withServer(dir, home.env, async (s) => {
          // Given the page loads and a live agent conversation is on screen.
          const address = await addProject(s.url, home, dir, "p");
          expect((await fetch(`${s.url}/`)).status).toBe(200);
          const turn = await sendChat(s.url, "hello");
          expect(turn.status, "the chat message from the page starts no turn").toBeLessThan(300);
          // And one route is made to fail on a request.
          editSource(app, "server/serve/routes.ts", 'if (path === "/") return page(deps.token);', 'if (path === "/api/boom") throw new Error("boom");\n    if (path === "/") return page(deps.token);');
          const bad = await until(() => fetch(`${s.url}/api/boom`), (r) => r.status !== 404);
          expect(bad.status).toBe(500);
          // The person reloads the page and it loads normally; the conversation is still on screen.
          await withTab(address, async (page) => {
            await page.locator("textarea").first().waitFor({ timeout: 3000 });
            await page.getByText("hello").first().waitFor({ timeout: 3000 });
            await page.reload();
            await page.locator("textarea").first().waitFor({ timeout: 3000 });
            await page.getByText("hello").first().waitFor({ timeout: 3000 });
          });
        }, { main: join(app, "server/cli/main.ts") });
      }),
    ),
  ));
