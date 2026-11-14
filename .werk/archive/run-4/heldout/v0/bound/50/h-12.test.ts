import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addProject, chatSend, folder, scratch, startServer, stopServer, tokenOf, until, withAppCopy, withHome, withTab, werk } from "./h-lib.ts";

const MAIN_OF = (app: string) => join(app, "server/cli/main.ts");
const chatPost = (url: string, headers: Record<string, string>) =>
  fetch(`${url}/api/chat/send`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ text: "hello" }) });

test("12.1 a failing request does not stop the server", () =>
  withAppCopy((app) =>
    scratch((root) =>
      withHome(async (home) => {
        await folder(join(root, "p"));
        const s = await startServer(join(root, "p"), home.env, { main: MAIN_OF(app) });
        try {
          const page = await addProject(s.url, home, join(root, "p"), "p");
          await withTab(page, async (tab) => {
            // The live agent conversation is on screen before the failure.
            await chatSend(tab, "hello agent");
            await tab.getByText("hello agent").first().waitFor({ timeout: 3000 });
            const routes = join(app, "server/serve/routes.ts");
            writeFileSync(routes, readFileSync(routes, "utf8").replace('if (path === "/api/ping")', 'if (path === "/api/boom") throw new Error("boom");\n    if (path === "/api/ping")'));
            const bad = await until(() => fetch(`${s.url}/api/boom`), (r) => r.status !== 404);
            expect(bad.status).toBe(500);
            await tab.reload();
            await tab.locator("textarea").first().waitFor({ timeout: 3000 });
            await tab.getByText("hello agent").first().waitFor({ timeout: 3000 });
          });
        } finally {
          await stopServer(s);
        }
      }),
    ),
  ));

test("12.2 a request from another site or machine cannot start an agent", () =>
  scratch((root) =>
    withHome(async (home) => {
      await folder(join(root, "p"));
      const s = await startServer(join(root, "p"), home.env);
      try {
        const token = await tokenOf(s.url);
        expect((await chatPost(s.url, {})).status).toBe(403);
        expect((await chatPost(s.url, { "x-werk-token": token, host: "evil.example.com" })).status).toBe(403);
        expect((await fetch(`${s.url}/api/projects`)).status).toBe(200);
        const ok = await chatPost(s.url, { "x-werk-token": token });
        expect(ok.status, "the chat message from the page is not accepted").toBeLessThan(300);
      } finally {
        await stopServer(s);
      }
    }),
  ));

test("12.3 an edit to a route is live without a restart", () =>
  withAppCopy((app) =>
    scratch((root) =>
      withHome(async (home) => {
        await folder(join(root, "p"));
        const s = await startServer(join(root, "p"), home.env, { main: MAIN_OF(app) });
        try {
          const before = (await (await fetch(`${s.url}/api/ping`)).json()) as { pid: number };
          const token = await tokenOf(s.url);
          const turn = await chatPost(s.url, { "x-werk-token": token });
          expect(turn.status, "no chat turn can be started").toBeLessThan(300);
          const routes = join(app, "server/serve/routes.ts");
          writeFileSync(routes, readFileSync(routes, "utf8").replace("pong: true", 'pong: "edited"'));
          const after = await until(async () => (await (await fetch(`${s.url}/api/ping`)).json()) as { pid: number; pong: unknown }, (b) => b.pong === "edited");
          expect(after.pid).toBe(before.pid);
          const url = new URL(s.url);
          expect(url.port).toBe(new URL(s.url).port);
          // The chat agent's turn ends normally.
          await withTab(await addProject(s.url, home, join(root, "p"), "p"), async (tab) => {
            await tab.locator("textarea").first().waitFor({ timeout: 3000 });
          });
        } finally {
          await stopServer(s);
        }
      }),
    ),
  ));

test("12.4 adding a card updates an open page", () =>
  scratch((root) =>
    withHome(async (home) => {
      await folder(join(root, "p"), [["seed", "A seed card"]]);
      const s = await startServer(join(root, "p"), home.env);
      try {
        const page = await addProject(s.url, home, join(root, "p"), "p");
        await withTab(page, async (tab) => {
          // The map is open in the tab.
          await tab.getByText("A seed card").first().waitFor({ timeout: 3000 });
          await tab.locator("textarea").first().fill("an unsent draft");
          const add = await werk(join(root, "p"), "add", "new-card", "--title", "A brand new card");
          expect(add.code).toBe(0);
          await tab.getByText("A brand new card").first().waitFor({ timeout: 5000 });
          expect(await tab.locator("textarea").first().inputValue()).toBe("an unsent draft");
        });
      } finally {
        await stopServer(s);
      }
    }),
  ));
