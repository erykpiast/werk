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
void startServer; void stopServer; void MAIN;
