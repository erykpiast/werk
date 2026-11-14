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
