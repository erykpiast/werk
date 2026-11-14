import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addProject, folder, scratch, startServer, stopServer, tokenOf, until, withAppCopy, withHome, withServer, withTab, werk, MAIN } from "./b-lib.ts";

const chatSend = (url: string, headers: Record<string, string>) =>
  fetch(`${url}/api/chat/send`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ text: "hello" }) });

/** The live conversation on the page: needs a chat pane in the browser. */
async function conversationOnScreen(url: string) {
  await withTab(url, async (page) => {
    await page.locator("textarea").first().waitFor({ timeout: 3000 });
  });
}

const addBoom = (app: string) => {
  const routes = join(app, "server/serve/routes.ts");
  writeFileSync(routes, readFileSync(routes, "utf8").replace('if (path === "/api/ping")', 'if (path === "/api/boom") throw new Error("boom");\n    if (path === "/api/ping")'));
};

test("12.1 a failing request does not stop the server", () =>
  withAppCopy((app) =>
    scratch((root) =>
      withHome(async (home) => {
        await folder(join(root, "p"), []);
        await withServer(join(root, "p"), home.env, async (s) => {
          expect((await fetch(`${s.url}/`)).status).toBe(200);
          addBoom(app);
          const bad = await until(() => fetch(`${s.url}/api/boom`), (r) => r.status !== 404);
          expect(bad.status).toBe(500);
          const again = await fetch(`${s.url}/`);
          expect(again.status).toBe(200);
          expect(await again.text()).toContain("werk-token");
          await conversationOnScreen(s.url);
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
          const token = await tokenOf(s.url);
          // The chat agent is in the middle of a turn.
          const turn = await chatSend(s.url, { "x-werk-token": token });
          expect(turn.status, "no chat turn can be started").toBeLessThan(300);
          const routes = join(app, "server/serve/routes.ts");
          writeFileSync(routes, readFileSync(routes, "utf8").replace("pong: true", 'pong: "edited"'));
          const after = await until(async () => (await (await fetch(`${s.url}/api/ping`)).json()) as { pid: number; pong: unknown }, (b) => b.pong === "edited");
          expect(after.pid).toBe(before.pid);
        }, { main: join(app, "server/cli/main.ts") });
      }),
    ),
  ));

test("12.4 adding a card updates an open page", () =>
  scratch((root) =>
    withHome(async (home) => {
      await folder(join(root, "p"), [["first-card", "First card"]]);
      await withServer(join(root, "p"), home.env, async (s) => {
        const home_ = await addProject(s.url, home, join(root, "p"), "p");
        await withTab(home_, async (page) => {
          await page.getByText("First card").first().waitFor({ timeout: 3000 });
          await page.locator("textarea").first().fill("an unsent draft", { timeout: 3000 });
          expect((await werk(join(root, "p"), "add", "new-card", "--title", "A brand new card")).code).toBe(0);
          await page.getByText("A brand new card").first().waitFor({ timeout: 5000 });
          expect(await page.locator("textarea").first().inputValue()).toBe("an unsent draft");
        });
      });
    }),
  ));
void startServer; void stopServer; void MAIN;
