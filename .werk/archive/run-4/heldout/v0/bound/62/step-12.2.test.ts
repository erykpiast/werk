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
void startServer; void stopServer; void MAIN;
