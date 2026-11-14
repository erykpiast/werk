import { expect, test } from "bun:test";
import { join } from "node:path";
import { addProject, chatPane, editFile, inBrowser, rawPost, tokenOf, until, werk, withServe } from "./h-lib.ts";

const CHAT = "/api/chat";
const send = (url: string, headers: Record<string, string>) =>
  fetch(`${url}${CHAT}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ text: "hello" }) });

test("12.1 a failing request does not stop the server", () =>
  withServe({ copy: true, hot: true }, async (run, app) => {
    expect((await fetch(run.url)).status).toBe(200);
    // One route is made to fail on a request.
    editFile(join(app, "server/serve/routes.ts"), 'if (path === "/api/ping")', 'if (path === "/api/boom") throw new Error("boom");\n    if (path === "/api/ping")');
    const failed = await until(() => fetch(`${run.url}/api/boom`), (r) => r.status !== 404);
    expect(failed.status).toBe(500);
    const again = await fetch(run.url);
    expect(again.status).toBe(200);
    const html = await again.text();
    expect(html).toContain("werk-token");
    expect(chatPane(html), "the served page has no chat pane, so no live conversation is on screen").toBe(true);
  }));

test("12.2 a request from another site or machine cannot start an agent", () =>
  withServe({}, async (run) => {
    const token = tokenOf(await (await fetch(run.url)).text());
    const noToken = await send(run.url, {});
    expect(noToken.status).toBe(403);
    expect(await rawPost(run.port, "evil.example.com", CHAT, { "x-werk-token": token }, '{"text":"hello"}')).toBe(403);
    expect((await fetch(`${run.url}/api/ping`)).status).toBe(200);
    const projects = await fetch(`${run.url}/api/projects`);
    expect(projects.status).toBe(200);
    // The same message from the page, with its token, starts an agent turn.
    const ok = await send(run.url, { "x-werk-token": token });
    expect(ok.status, "a chat message with the page's token is not accepted").toBeLessThan(300);
  }));

test("12.3 an edit to a route is live without a restart", () =>
  withServe({ copy: true, hot: true }, async (run, app) => {
    const token = tokenOf(await (await fetch(run.url)).text());
    const before = (await (await fetch(`${run.url}/api/ping`)).json()) as { pid: number };
    // The chat agent is in the middle of a turn.
    const turn = await send(run.url, { "x-werk-token": token });
    expect(turn.status, "no chat turn can start").toBeLessThan(300);
    editFile(join(app, "server/serve/routes.ts"), "pong: true", 'pong: "edited"');
    const after = await until(async () => (await (await fetch(`${run.url}/api/ping`)).json()) as { pid: number; pong: unknown }, (b) => b.pong === "edited");
    expect(after.pid).toBe(before.pid);
    expect(new URL(run.url).port).toBe(String(run.port));
    await turn.text();
    expect(chatPane(await (await fetch(run.url)).text())).toBe(true);
  }));

test("12.4 adding a card updates an open page", () =>
  withServe({}, async (run) => {
    const { name } = await addProject(run);
    await inBrowser(async (page) => {
      await page.goto(run.url);
      const added = await werk(run.dir, "add", "fresh-card", "--title", "Brand new card", "--why", "why");
      expect(added.code).toBe(0);
      await page.getByText("Brand new card").first().waitFor({ timeout: 5000 });
      const draft = page.locator("textarea, [contenteditable]").first();
      await draft.fill("an unsent draft", { timeout: 3000 });
      expect(await draft.inputValue()).toBe("an unsent draft");
    });
    void name;
  }));
