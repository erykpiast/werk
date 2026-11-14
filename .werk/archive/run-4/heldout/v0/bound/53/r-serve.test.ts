import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chatSend, openCard, ok, post, rawPost, tokenOf, until, werk, withAppCopy, withProject, withServer, withTab } from "./r-lib.ts";

const CHAT_SEND = "/api/chat/send";
const send = (url: string, headers: Record<string, string>) =>
  fetch(`${url}${CHAT_SEND}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ text: "hello" }) });

const editRoutes = (app: string, change: (text: string) => string) => {
  const routes = join(app, "server/serve/routes.ts");
  writeFileSync(routes, change(readFileSync(routes, "utf8")));
};

test("12.1 a failing request does not stop the server", () =>
  withAppCopy((app) =>
    withProject((dir) =>
      withServer(
        dir,
        async (url, page) => {
          await withTab(page, async (tab) => {
            // The live agent conversation: the person sends a message in the chat pane.
            await chatSend(tab, "hello agent");
            await tab.getByText("hello agent").first().waitFor({ timeout: 5000 });
            editRoutes(app, (t) => t.replace('if (path === "/api/ping")', 'if (path === "/api/boom") throw new Error("boom");\n    if (path === "/api/ping")'));
            const bad = await until(() => fetch(`${url}/api/boom`), (r) => r.status !== 404);
            expect(bad.status).toBe(500);
            expect((await fetch(`${url}/`)).status).toBe(200);
            await tab.reload();
            await tab.getByText("hello agent").first().waitFor({ timeout: 5000 });
          });
        },
        { main: join(app, "server/cli/main.ts") },
      ),
    ),
  ));

test("12.2 a request from another site or machine cannot start an agent", () =>
  withProject((dir) =>
    withServer(dir, async (url, page) => {
      await withTab(url, async (tab) => {
        expect(await tab.title()).toBe("werk");
      });
      const token = await tokenOf(url);
      expect((await send(url, {})).status).toBe(403);
      expect(await rawPost(url, CHAT_SEND, "evil.example.com", { "x-werk-token": token }, JSON.stringify({ text: "hello" }))).toBe(403);
      // Reading the map needs no token.
      expect((await fetch(`${page}api/map`)).status).toBe(200);
      // The same message from the page, with its token, starts an agent turn.
      const sent = await send(url, { "x-werk-token": token });
      expect(sent.status, "the chat message with the page's token is not accepted").toBeLessThan(300);
    }),
  ));

test("12.3 an edit to a route is live without a restart", () =>
  withAppCopy((app) =>
    withProject((dir) =>
      withServer(
        dir,
        async (url, page) => {
          const before = (await (await fetch(`${url}/api/ping`)).json()) as { pid: number; pong: unknown };
          await withTab(page, async (tab) => {
            // The chat agent is in the middle of a turn.
            await chatSend(tab, "hello agent");
            await tab.getByText("hello agent").first().waitFor({ timeout: 5000 });
            editRoutes(app, (t) => t.replace("pong: true", 'pong: "edited"'));
            const after = await until(async () => (await (await fetch(`${url}/api/ping`)).json()) as { pid: number; pong: unknown }, (b) => b.pong === "edited");
            expect(after.pid).toBe(before.pid);
            // The turn continues and ends normally: the agent's reply shows.
            await tab.getByText(/agent|reply/i).nth(1).waitFor({ timeout: 10000 });
          });
        },
        { main: join(app, "server/cli/main.ts") },
      ),
    ),
  ));

test("12.4 adding a card updates an open page", () =>
  withProject(async (dir) => {
    await ok(dir, "add", "first-card", "--title", "First card");
    await withServer(dir, async (_url, page) => {
      await withTab(page, async (tab) => {
        await tab.getByText("First card").first().waitFor({ timeout: 3000 }).catch(() => {
          throw new Error("the project's page shows no card");
        });
        await tab.locator("textarea").first().fill("an unsent draft", { timeout: 3000 });
        expect((await werk(dir, "add", "new-card", "--title", "A brand new card")).code).toBe(0);
        await tab.getByText("A brand new card").first().waitFor({ timeout: 5000 });
        expect(await tab.locator("textarea").first().inputValue()).toBe("an unsent draft");
      });
    });
  }));

const CODE = "function f() {\n    const x = 1;\n\t  return x;\n}";

test("14.2 code fences get colour by tag name, or stay plain", () =>
  withProject(async (dir) => {
    const body = ["ts", "TypeScript", "nosuchlang", ""].map((t) => `\`\`\`${t}\n${CODE}\n\`\`\``).join("\n\n");
    await ok(dir, "add", "fences", "--title", "Fences", "--body", body);
    await ok(dir, "accept", "fences", "--actor", "you");
    await withServer(dir, async (_url, page) => {
      await withTab(page, async (tab) => {
        await openCard(tab, "Fences");
        const boxes = tab.locator("pre");
        await boxes.first().waitFor({ timeout: 3000 });
        expect(await boxes.count()).toBe(4);
        for (let i = 0; i < 4; i++) {
          const box = boxes.nth(i);
          expect(await box.evaluate((el) => getComputedStyle(el).overflowX)).toMatch(/auto|scroll/);
          expect(await box.locator("code").innerText()).toBe(CODE);
          const colours = await box.locator("code *").evaluateAll((els) => new Set(els.map((e) => getComputedStyle(e).color)).size);
          expect(colours > 0).toBe(i < 2);
        }
        // The tagged blocks show their tag in the corner.
        const text = await tab.locator("body").innerText();
        expect(text).toContain("ts");
        expect(text).toContain("TypeScript");
        expect(text).toContain("nosuchlang");
        // A chat message that opens a fence and never closes it still shows in a box.
        await chatSend(tab, "```ts\nconst open = 1;");
        await tab.locator("pre", { hasText: "const open = 1;" }).first().waitFor({ timeout: 5000 });
      });
    });
  }));

test("14.3 card ids link only when the map can open the card", () =>
  withProject(async (dir) => {
    await ok(dir, "add", "ui-render", "--title", "Render the UI");
    await ok(dir, "accept", "ui-render", "--actor", "you");
    await ok(dir, "add", "what-card", "--title", "A card named what");
    await ok(dir, "add", "map-remove", "--title", "A card to remove");
    await ok(dir, "accept", "map-remove", "--actor", "you");
    await ok(dir, "add", "reader", "--title", "Reader", "--body", "See ui-render, #what, what, and map-remove.");
    await ok(dir, "accept", "reader", "--actor", "you");
    await withServer(dir, async (_url, page) => {
      await withTab(page, async (tab) => {
        await openCard(tab, "Reader");
        await tab.getByText("See ").first().waitFor({ timeout: 3000 });
        // The card map-remove leaves the map before the person opens the card.
        await ok(dir, "remove", "map-remove");
        await tab.reload();
        const link = tab.locator('a[href="#ui-render"]');
        expect(await link.count()).toBe(1);
        expect(await link.locator("xpath=self::*[self::code or .//code or ancestor::code]").count()).toBe(1);
        const hash = tab.locator('a[href="#what"]');
        expect(await hash.count()).toBe(1);
        expect(await tab.locator("a", { hasText: /^what$/ }).count()).toBe(0);
        expect(await tab.locator('a[href="#map-remove"]').count()).toBe(0);
        const body = await tab.locator("body").innerText();
        expect(body).toMatch(/what,/);
        expect(body).toMatch(/map-remove\./);
        await link.click();
        await tab.getByText("Render the UI").first().waitFor({ timeout: 3000 });
        expect(tab.url()).toContain("ui-render");
      });
    });
  }));

test("14.5 a tile shows references as text, and chat shows links", () =>
  withProject(async (dir) => {
    await ok(dir, "add", "ui-render", "--title", "Render the UI");
    await ok(dir, "accept", "ui-render", "--actor", "you");
    await ok(dir, "add", "ui-reflink", "--title", "Link **ids** like ui-render");
    await ok(dir, "accept", "ui-reflink", "--actor", "you");
    await withServer(dir, async (_url, page) => {
      await withTab(page, async (tab) => {
        const tile = tab.locator("[data-card-id='ui-reflink'], [data-id='ui-reflink'], article, li").filter({ hasText: "Link" }).first();
        await tile.waitFor({ timeout: 3000 }).catch(() => {
          throw new Error("the map shows no tile for the card ui-reflink");
        });
        expect(await tile.locator("strong, b").filter({ hasText: "ids" }).count()).toBe(1);
        expect(await tile.getByText("ui-render", { exact: false }).count()).toBeGreaterThan(0);
        expect(await tile.locator("a").count()).toBe(0);
        // The agent's reply says "Check ui-render." and the chat shows a link.
        await chatSend(tab, "say: Check ui-render.");
        const link = tab.locator('a[href="#ui-render"]', { hasText: "#ui-render" });
        await link.first().waitFor({ timeout: 10000 });
      });
    });
  }));

void post;
