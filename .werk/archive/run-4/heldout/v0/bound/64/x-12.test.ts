import { expect, test } from "bun:test";
import { join } from "node:path";
import { addProject, folder, scratch, tokenOf, until, werk, withAppCopy, withHome, withServer, withTab } from "./b-lib.ts";
import { agentEnv, editSource, listener, sendChat } from "./x-lib.ts";

const chatBox = (page: import("@playwright/test").Page) => page.locator("textarea").first();

test("12.1 a failing request does not stop the server", () =>
  withAppCopy((app) =>
    scratch((root) =>
      withHome(async (home) => {
        const dir = join(root, "p");
        await folder(dir, [["first-card", "First card"]]);
        await withServer(dir, agentEnv(home), async (s) => {
          // Given the page loads and a live agent conversation is on screen.
          const address = await addProject(s.url, home, dir, "p");
          expect((await fetch(`${s.url}/`)).status).toBe(200);
          const turn = await sendChat(s.url, "hello");
          expect(turn.status, "the chat message from the page starts no turn").toBeLessThan(300);
          // And one route is made to fail on a request.
          editSource(app, "server/serve/routes.ts", 'if (path === "/") return page(deps.token);', 'if (path === "/api/boom") throw new Error("boom");\n    if (path === "/") return page(deps.token);');
          const bad = await until(() => fetch(`${s.url}/api/boom`), (r) => r.status !== 404);
          expect(bad.status).toBe(500);
          // The person reloads the page: it loads normally, and the conversation is still on screen.
          await withTab(address, async (page) => {
            await chatBox(page).waitFor({ timeout: 3000 });
            await page.getByText("hello").first().waitFor({ timeout: 3000 });
            await page.reload();
            await chatBox(page).waitFor({ timeout: 3000 });
            await page.getByText("hello").first().waitFor({ timeout: 3000 });
          });
        }, { main: join(app, "server/cli/main.ts") });
      }),
    ),
  ));

/** A request with a Host that is not a loopback name, sent over the loopback address. */
async function rawSend(url: string, host: string, headers: Record<string, string>) {
  const body = JSON.stringify({ text: "hello" });
  const lines = ["POST /api/chat/send HTTP/1.1", `Host: ${host}`, "content-type: application/json", `content-length: ${body.length}`, ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`), "connection: close", "", body];
  let text = "";
  await Bun.connect({
    hostname: "127.0.0.1",
    port: Number(new URL(url).port),
    socket: { open: (sock) => void sock.write(lines.join("\r\n")), data: (_s, d) => void (text += d.toString()), close() {}, error() {} },
  });
  for (const end = Date.now() + 3000; Date.now() < end && !text.includes("\r\n"); ) await Bun.sleep(20);
  return Number(text.match(/^HTTP\/1\.1 (\d+)/)?.[1]);
}

test("12.2 a request from another site or machine cannot start an agent", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = join(root, "p");
      await folder(dir, []);
      await withServer(dir, agentEnv(home), async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        const token = await tokenOf(s.url);
        const send = (headers: Record<string, string>) =>
          fetch(`${s.url}/api/chat/send`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ text: "hello" }) });
        expect((await send({})).status).toBe(403);
        expect(await rawSend(s.url, "evil.example.com", { "x-werk-token": token })).toBe(403);
        // Reading the map without the token succeeds.
        expect((await fetch(`${s.url}/p/p/api/map`)).status).toBe(200);
        // The same message from the page, with its token, starts an agent turn.
        await withTab(address, async (page) => {
          await chatBox(page).fill("hello", { timeout: 3000 });
          await page.keyboard.press("Enter");
          await page.getByText("Check ui-render.").first().waitFor({ timeout: 5000 });
        });
      });
    }),
  ));

test("12.3 an edit to a route is live without a restart", () =>
  withAppCopy((app) =>
    scratch((root) =>
      withHome(async (home) => {
        const dir = join(root, "p");
        await folder(dir, []);
        await withServer(dir, agentEnv(home), async (s) => {
          await addProject(s.url, home, dir, "p");
          const ping = async () => (await (await fetch(`${s.url}/p/p/api/ping`)).json()) as { answer?: string };
          const process = listener(s.url);
          expect(process).not.toBe("");
          // The chat agent is in the middle of a turn.
          const turn = await sendChat(s.url, "hello");
          expect(turn.status, "the chat message starts no turn").toBeLessThan(300);
          // An agent edits a route handler so that it gives a new answer.
          editSource(app, "server/serve/routes.ts", "Response.json({ project: name, root: context.root })", 'Response.json({ project: name, root: context.root, answer: "new" })');
          expect((await until(ping, (b) => b.answer === "new")).answer).toBe("new");
          expect(listener(s.url)).toBe(process);
          // The turn continues and ends normally.
          await until(async () => (await (await fetch(`${s.url}/p/p/api/chat`)).json()) as { state?: string }, (c) => c.state === "ended" || c.state === "idle");
        }, { main: join(app, "server/cli/main.ts") });
      }),
    ),
  ));

test("12.4 adding a card updates an open page", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = join(root, "p");
      await folder(dir, [["first-card", "First card"]]);
      await withServer(dir, agentEnv(home), async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        await withTab(address, async (page) => {
          await page.getByText("First card").first().waitFor({ timeout: 3000 });
          await chatBox(page).fill("an unsent draft", { timeout: 3000 });
          expect((await werk(dir, "add", "new-card", "--title", "A brand new card")).code).toBe(0);
          await page.getByText("A brand new card").first().waitFor({ timeout: 5000 });
          expect(await chatBox(page).inputValue()).toBe("an unsent draft");
        });
      });
    }),
  ));
