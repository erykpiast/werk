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
void startServer; void stopServer; void MAIN;
