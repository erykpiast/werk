import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { projects, addProject, chatSend, folder, scratch, tokenOf, until, withAppCopy, withHome, withServer, withTab, werk } from "./b-lib.ts";

const send = async (url: string, name: string, headers: Record<string, string>) =>
  fetch(`${url}/p/${encodeURIComponent(name)}/api/chat/send`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ text: "hello" }) });

/** The person adds the folder through the folder dialog; the project is named after the folder. */
const nameOf = async (url: string, dir: string, home: { pick(p: string): void }) => {
  await addProject(url, home, dir, basename(dir));
  return basename(dir);
};

const editRoutes = (app: string, from: string, to: string) => {
  const routes = join(app, "server/serve/routes.ts");
  const text = readFileSync(routes, "utf8");
  if (!text.includes(from)) throw new Error(`routes.ts has no '${from}'`);
  writeFileSync(routes, text.replace(from, to));
};

test("12.1 a failing request does not stop the server", () =>
  withAppCopy((app) =>
    scratch((root) =>
      withHome(async (home) => {
        const dir = join(root, "p");
        await folder(dir, []);
        await withServer(dir, home.env, async (s) => {
          const name = await nameOf(s.url, dir, home);
          await withTab(`${s.url}/p/${encodeURIComponent(name)}/`, async (page) => {
            editRoutes(app, 'if (local === "api/ping")', 'if (local === "api/boom") throw new Error("boom");\n  if (local === "api/ping")');
            const bad = await until(() => fetch(`${s.url}/p/${encodeURIComponent(name)}/api/boom`), (r) => r.status !== 404);
            expect(bad.status).toBe(500);
            await page.reload();
            expect((await fetch(`${s.url}/`)).status).toBe(200);
            await page.locator("textarea").first().waitFor({ timeout: 3000 });
          });
        }, { main: join(app, "server/cli/main.ts"), bunArgs: ["--hot"] });
      }),
    ),
  ));

test("12.2 a request from another site or machine cannot start an agent", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = join(root, "p");
      await folder(dir, []);
      await withServer(dir, home.env, async (s) => {
        const name = await nameOf(s.url, dir, home);
        const token = await tokenOf(s.url);
        expect((await send(s.url, name, {})).status).toBe(403);
        expect((await send(s.url, name, { "x-werk-token": token, host: "evil.example.com" })).status).toBe(403);
        expect((await fetch(`${s.url}/p/${encodeURIComponent(name)}/api/map`)).status).toBe(200);
        const ok = await send(s.url, name, { "x-werk-token": token });
        expect(ok.status, "the chat message from the page is not accepted").toBeLessThan(300);
      });
    }),
  ));

test("12.3 an edit to a route is live without a restart", () =>
  withAppCopy((app) =>
    scratch((root) =>
      withHome(async (home) => {
        const dir = join(root, "p");
        await folder(dir, []);
        await withServer(dir, home.env, async (s) => {
          const name = await nameOf(s.url, dir, home);
          const ping = `${s.url}/p/${encodeURIComponent(name)}/api/ping`;
          const tokenBefore = await tokenOf(s.url);
          const turn = await send(s.url, name, { "x-werk-token": tokenBefore });
          expect(turn.status, "no chat turn can be started").toBeLessThan(300);
          editRoutes(app, "Response.json({ project: name, root: context.root })", 'Response.json({ project: name, root: context.root, answer: "new" })');
          const after = await until(async () => (await (await fetch(ping)).json()) as { answer?: string }, (b) => b.answer === "new");
          expect(after.answer).toBe("new");
          expect(await tokenOf(s.url)).toBe(tokenBefore);
        }, { main: join(app, "server/cli/main.ts"), bunArgs: ["--hot"] });
      }),
    ),
  ));

test("12.4 adding a card updates an open page", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = join(root, "p");
      await folder(dir, []);
      await withServer(dir, home.env, async (s) => {
        const name = await nameOf(s.url, dir, home);
        await withTab(`${s.url}/p/${encodeURIComponent(name)}/`, async (page) => {
          await page.getByText("What", { exact: true }).first().waitFor({ timeout: 3000 });
          const box = page.locator("textarea").first();
          await box.waitFor({ timeout: 3000 });
          await box.fill("an unsent draft");
          expect((await werk(dir, "add", "seat-price", "--title", "Seat price card")).code).toBe(0);
          await page.getByText("Seat price card").first().waitFor({ timeout: 5000 });
          expect(await box.inputValue()).toBe("an unsent draft");
        });
      });
    }),
  ));
void chatSend; void projects;
