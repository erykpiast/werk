import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Page } from "@playwright/test";
import { addProject, chatSend, CHECKOUT, folder, post, scratch, until, withAppCopy, withHome, withServer, withTab, werk } from "./b-lib.ts";

const both = (r: { out: string; err: string }) => `${r.out}${r.err}`;
const ok = async (dir: string, ...args: string[]) => {
  const r = await werk(dir, ...args);
  if (r.code !== 0) throw new Error(`werk ${args.join(" ")}: exit ${r.code}: ${both(r).trim()}`);
  return r;
};
/** A project folder whose cards are real, and the address of its pages once the person adds it. */
async function project(root: string, home: Parameters<typeof addProject>[1], url: string, cards: [string, string, string?][]) {
  const dir = join(root, "p");
  await folder(dir, []);
  for (const [id, title, body] of cards) {
    await ok(dir, "add", id, "--title", title, ...(body ? ["--body", body] : []));
    await ok(dir, "accept", id, "--actor", "you");
  }
  return { dir, home: await addProject(url, home, dir, "p") };
}
const FAKE_BIN = join(CHECKOUT, "tests/fake-agent/bin");
const withFake = (env: Record<string, string>, reply?: string) => {
  const script = join(env.WERK_HOME as string, "fake-script.json");
  const text = reply ?? "Fake reply.";
  writeFileSync(script, JSON.stringify({ roles: { chat: { replies: [[{ event: { type: "assistant", message: { content: [{ type: "text", text }] } } }]] } } }));
  return { ...env, PATH: `${FAKE_BIN}:${process.env.PATH}`, WERK_FAKE_SCRIPT: script };
};
/** The person opens a card from the project's home by its title. */
async function openCard(page: Page, title: string) {
  await page.getByText(title).first().click({ timeout: 4000 });
}
const strictServer = (dir: string, env: Record<string, string>, body: Parameters<typeof withServer>[2], opts = {}) => withServer(dir, env, body, opts);

test("12.1 a failing request does not stop the server", () =>
  withAppCopy((app) =>
    scratch((root) =>
      withHome(async (home) => {
        const env = withFake(home.env);
        await folder(join(root, "p"), []);
        await strictServer(join(root, "p"), env, async (s) => {
          const pageUrl = await addProject(s.url, home, join(root, "p"), "p");
          await withTab(pageUrl, async (page) => {
            await chatSend(page, "hello agent");
            await page.getByText("hello agent").first().waitFor({ timeout: 4000 });
            // One route is made to fail on a request.
            const routes = join(app, "server/serve/routes.ts");
            writeFileSync(routes, readFileSync(routes, "utf8").replace('if (path === "/api/ping")', 'if (path === "/api/boom") throw new Error("boom");\n    if (path === "/api/ping")'));
            const status = await until(() => page.evaluate(async () => (await fetch("/api/boom")).status), (v) => v !== 404);
            expect(status).toBe(500);
            await page.reload();
            await page.getByText("hello agent").first().waitFor({ timeout: 4000 });
          });
        }, { main: join(app, "server/cli/main.ts"), bunArgs: ["--hot"] });
      }),
    ),
  ));

test("12.2 a request from another site or machine cannot start an agent", () =>
  scratch((root) =>
    withHome(async (home) => {
      const env = withFake(home.env);
      await folder(join(root, "p"), []);
      await strictServer(join(root, "p"), env, async (s) => {
        const pageUrl = await addProject(s.url, home, join(root, "p"), "p");
        await withTab(pageUrl, async (page) => {
          // The page sends a chat message; its request is the one a stranger would copy.
          const sent = page.waitForRequest((r) => r.method() === "POST" && !r.url().includes("/api/projects"), { timeout: 4000 });
          const [request] = await Promise.all([sent, chatSend(page, "from the page")]).catch((e: Error) => {
            throw new Error(`the page sent no chat request: ${e.message.split("\n")[0]}`);
          });
          const body = request.postData() ?? "";
          const headers = { "content-type": "application/json" };
          const noToken = await fetch(request.url(), { method: "POST", headers, body });
          expect(noToken.status).toBe(403);
          const token = request.headers()["x-werk-token"] ?? "";
          const badHost = await fetch(request.url(), { method: "POST", headers: { ...headers, "x-werk-token": token, host: "evil.example.com" }, body });
          expect(badHost.status).toBe(403);
          await page.getByText("from the page").first().waitFor({ timeout: 4000 });
          expect(await page.getByText("from the page").count()).toBe(1);
          expect((await fetch(`${s.url}/p/p/api/map`)).status).toBe(200);
        });
      });
    }),
  ));

test("12.3 an edit to a route is live without a restart", () =>
  withAppCopy((app) =>
    scratch((root) =>
      withHome(async (home) => {
        const env = withFake(home.env);
        await folder(join(root, "p"), []);
        await strictServer(join(root, "p"), { ...env, WERK_DEV: "1" }, async (s) => {
          const before = (await (await fetch(`${s.url}/api/ping`)).json()) as { pid: number };
          const pageUrl = await addProject(s.url, home, join(root, "p"), "p");
          await withTab(pageUrl, async (page) => {
            await chatSend(page, "start a turn");
            const routes = join(app, "server/serve/routes.ts");
            writeFileSync(routes, readFileSync(routes, "utf8").replace("pong: true", 'pong: "edited"'));
            const after = await until(async () => (await (await fetch(`${s.url}/api/ping`)).json()) as { pid: number; pong: unknown }, (b) => b.pong === "edited");
            expect(after.pid).toBe(before.pid);
            await page.getByText("Fake reply.").first().waitFor({ timeout: 6000 });
          });
        }, { main: join(app, "server/cli/main.ts"), bunArgs: ["--hot"] });
      }),
    ),
  ));

test("12.4 adding a card updates an open page", () =>
  scratch((root) =>
    withHome(async (home) => {
      await folder(join(root, "p"), []);
      await strictServer(join(root, "p"), home.env, async (s) => {
        const { dir, home: pageUrl } = await project(root, home, s.url, [["first-card", "First card"]]);
        await withTab(pageUrl, async (page) => {
          await page.getByText("First card").first().waitFor({ timeout: 4000 });
          await page.locator("textarea").first().fill("an unsent draft", { timeout: 4000 });
          await ok(dir, "add", "new-card", "--title", "A brand new card");
          await page.getByText("A brand new card").first().waitFor({ timeout: 6000 });
          expect(await page.locator("textarea").first().inputValue()).toBe("an unsent draft");
        });
      });
    }),
  ));

const CODE = "function f() {\n    const x = 1;\n\t  return x;\n}";
test("14.2 code fences get colour by tag name, or stay plain", () =>
  scratch((root) =>
    withHome(async (home) => {
      const env = withFake(home.env);
      await folder(join(root, "p"), []);
      const body = ["ts", "TypeScript", "nosuchlang", ""].map((t) => `\`\`\`${t}\n${CODE}\n\`\`\``).join("\n\n");
      await strictServer(join(root, "p"), env, async (s) => {
        const { home: pageUrl } = await project(root, home, s.url, [["fences", "Fences card", body]]);
        await withTab(pageUrl, async (page) => {
          await openCard(page, "Fences card");
          const boxes = page.locator(".code-box");
          await boxes.first().waitFor({ timeout: 4000 });
          expect(await boxes.count()).toBe(4);
          for (let i = 0; i < 4; i++) {
            const box = boxes.nth(i);
            expect(await box.locator("pre").evaluate((e) => getComputedStyle(e).overflowX)).toBe("auto");
            expect(await box.locator("code").evaluate((e) => e.textContent)).toBe(CODE);
            expect(await box.locator("[class^=tok-]").count() > 0).toBe(i < 2);
          }
          expect(await boxes.nth(0).locator(".code-tag").textContent()).toBe("ts");
          expect(await boxes.nth(1).locator(".code-tag").textContent()).toBe("TypeScript");
          expect(await boxes.nth(2).locator(".code-tag").textContent()).toBe("nosuchlang");
          expect(await boxes.nth(3).locator(".code-tag").count()).toBe(0);
          await chatSend(page, "```ts\nunclosed-marker");
          await page.locator(".code-box", { hasText: "unclosed-marker" }).first().waitFor({ timeout: 4000 });
        });
      });
    }),
  ));

test("14.3 card ids link only when the map can open the card", () =>
  scratch((root) =>
    withHome(async (home) => {
      await folder(join(root, "p"), []);
      await strictServer(join(root, "p"), home.env, async (s) => {
        const { dir, home: pageUrl } = await project(root, home, s.url, [
          ["ui-render", "UI render card"],
          ["map-remove", "Removable card"],
        ]);
        await ok(dir, "remove", "map-remove");
        await ok(dir, "add", "linker", "--title", "Linker card", "--body", "See ui-render, #what, what, and map-remove.");
        await ok(dir, "accept", "linker", "--actor", "you");
        await withTab(pageUrl, async (page) => {
          await openCard(page, "Linker card");
          const body = page.locator("a.ref");
          await body.first().waitFor({ timeout: 4000 });
          expect(await body.allTextContents()).toEqual(["#ui-render", "#what"]);
          expect(await page.locator("a.ref code").count()).toBe(2);
          expect(await page.getByText("map-remove").first().evaluate((e) => e.closest("a") === null)).toBe(true);
          await page.locator("a.ref", { hasText: "#ui-render" }).click();
          await page.getByText("UI render card").first().waitFor({ timeout: 4000 });
          expect(page.url()).toContain("ui-render");
        });
      });
    }),
  ));

test("14.5 a tile shows references as text, and chat shows links", () =>
  scratch((root) =>
    withHome(async (home) => {
      const env = withFake(home.env, "Check ui-render.");
      await folder(join(root, "p"), []);
      await strictServer(join(root, "p"), env, async (s) => {
        const { home: pageUrl } = await project(root, home, s.url, [
          ["ui-render", "UI render card"],
          ["ui-reflink", "Link **ids** like ui-render"],
        ]);
        await withTab(pageUrl, async (page) => {
          const tile = page.locator("*", { has: page.locator("strong", { hasText: "ids" }) }).last();
          await tile.waitFor({ timeout: 4000 });
          expect(await tile.locator("strong").first().textContent()).toBe("ids");
          expect(await tile.getByText("ui-render").count()).toBeGreaterThan(0);
          expect(await tile.locator("a").count()).toBe(0);
          await chatSend(page, "say it");
          const link = page.locator("a.ref", { hasText: "#ui-render" });
          await link.first().waitFor({ timeout: 6000 });
          expect(await link.first().getAttribute("href")).toContain("ui-render");
        });
      });
    }),
  ));
void post; void resolve;
