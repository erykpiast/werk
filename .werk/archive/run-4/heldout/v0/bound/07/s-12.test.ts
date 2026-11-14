import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addProject, folder, scratch, tokenOf, until, werk, withAppCopy, withHome, withServer, withTab } from "./b-lib.ts";

const chatSend = (url: string, headers: Record<string, string>) =>
  fetch(`${url}/api/chat/send`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ text: "hello" }) });

/** The live conversation on screen: needs a chat pane in the browser. */
const chatOnScreen = (url: string) =>
  withTab(url, async (page) => {
    await page.locator("textarea").first().waitFor({ timeout: 3000 });
  });

const editRoutes = (app: string, from: string, to: string) => {
  const routes = join(app, "server/serve/routes.ts");
  const text = readFileSync(routes, "utf8");
  if (!text.includes(from)) throw new Error(`binder: ${from} not in routes.ts`);
  writeFileSync(routes, text.replace(from, to));
};

test("12.1 a failing request does not stop the server", () =>
  withAppCopy((app) =>
    scratch((root) =>
      withHome(async (home) => {
        await folder(join(root, "p"), []);
        await withServer(join(root, "p"), home.env, async (s) => {
          expect((await fetch(`${s.url}/`)).status).toBe(200);
          editRoutes(app, 'if (path === "/api/ping")', 'if (path === "/api/boom") throw new Error("boom");\n    if (path === "/api/ping")');
          const bad = await until(() => fetch(`${s.url}/api/boom`), (r) => r.status !== 404);
          expect(bad.status).toBe(500);
          const again = await fetch(`${s.url}/`);
          expect(again.status).toBe(200);
          await chatOnScreen(s.url);
        }, { main: join(app, "server/cli/main.ts") });
      }),
    ),
  ));

test("12.2 a request from another site or machine cannot start an agent", () =>
  scratch((root) =>
    withHome(async (home) => {
      await folder(join(root, "p"), []);
      await withServer(join(root, "p"), home.env, async (s) => {
        const token = await tokenOf(s.url);
        expect((await chatSend(s.url, {})).status).toBe(403);
        expect((await chatSend(s.url, { "x-werk-token": token, host: "evil.example.com" })).status).toBe(403);
        expect((await fetch(`${s.url}/api/projects`)).status).toBe(200);
        const ok = await chatSend(s.url, { "x-werk-token": token });
        expect(ok.status, "the chat message from the page is not accepted").toBeLessThan(300);
      });
    }),
  ));

test("12.3 an edit to a route is live without a restart", () =>
  withAppCopy((app) =>
    scratch((root) =>
      withHome(async (home) => {
        await folder(join(root, "p"), []);
        await withServer(join(root, "p"), home.env, async (s) => {
          const before = (await (await fetch(`${s.url}/api/ping`)).json()) as { pid: number };
          const turn = await chatSend(s.url, { "x-werk-token": await tokenOf(s.url) });
          expect(turn.status, "no chat turn can be started").toBeLessThan(300);
          editRoutes(app, "pong: true", 'pong: "edited"');
          const after = await until(async () => (await (await fetch(`${s.url}/api/ping`)).json()) as { pid: number; pong: unknown }, (b) => b.pong === "edited");
          expect(after.pid).toBe(before.pid);
        }, { main: join(app, "server/cli/main.ts") });
      }),
    ),
  ));

test("12.4 adding a card updates an open page", () =>
  scratch((root) =>
    withHome(async (home) => {
      await folder(join(root, "p"), []);
      expect((await werk(join(root, "p"), "add", "first-card", "--title", "First card")).code).toBe(0);
      expect((await werk(join(root, "p"), "accept", "first-card", "--actor", "you")).code).toBe(0);
      await withServer(join(root, "p"), home.env, async (s) => {
        const address = await addProject(s.url, home, join(root, "p"), "p");
        await withTab(address, async (page) => {
          await page.getByText("First card").first().waitFor({ timeout: 3000 });
          await page.locator("textarea").first().fill("an unsent draft", { timeout: 3000 });
          expect((await werk(join(root, "p"), "add", "new-card", "--title", "A brand new card")).code).toBe(0);
          await page.getByText("A brand new card").first().waitFor({ timeout: 5000 });
          expect(await page.locator("textarea").first().inputValue()).toBe("an unsent draft");
        });
      });
    }),
  ));
