import { expect, test } from "bun:test";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { chatExists, editFile, freePort, rawPost, startServe, tokenOf, until, werkIn, withServe } from "./bind12-lib.ts";

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("12.1 a failing request does not stop the server", () =>
  withServe({ copy: true, hot: true }, async (r, app) => {
    const pageBefore = await fetch(r.url);
    expect(pageBefore.status).toBe(200);
    // One route is made to fail: a handler that throws.
    editFile(join(app, "server/serve/routes.ts"), 'if (url.pathname === "/") return page(deps.token);', 'if (url.pathname === "/api/boom") throw new Error("boom");\n    if (url.pathname === "/") return page(deps.token);');
    const boom = await until(() => fetch(`${r.url}/api/boom`), (x) => x.status !== 404);
    expect(boom.status).toBe(500);
    const reload = await fetch(r.url);
    expect(reload.status).toBe(200);
    expect(await reload.text()).toContain("werk-token");
    expect((await fetch(`${r.url}/api/ping`)).status).toBe(200);
    // The live agent conversation must still be on screen.
    expect(await chatExists(r)).toBe(true);
  }));

test("12.2 a request from another site or machine cannot start an agent", () =>
  withServe({}, async (r) => {
    const token = tokenOf(await (await fetch(r.url)).text());
    const msg = JSON.stringify({ message: "hello" });
    const send = (headers: Record<string, string>) => fetch(`${r.url}/api/chat`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: msg });
    expect((await send({})).status).toBe(403);
    expect((await rawPost(r.port, "evil.example.com", "/api/chat", { "x-werk-token": token }, msg))).toBe(403);
    expect((await rawPost(r.port, "evil.example.com", "/api/chat", {}, msg))).toBe(403);
    // Reading without the token succeeds.
    expect((await fetch(r.url)).status).toBe(200);
    // The page's own send, with its token, starts a turn: it must be accepted.
    const ok = await send({ "x-werk-token": token });
    expect(ok.status).toBeLessThan(300);
  }));

test("12.3 an edit to a route is live without a restart", () =>
  withServe({ copy: true, hot: true }, async (r, app) => {
    const before = await (await fetch(`${r.url}/api/ping`)).json();
    editFile(join(app, "server/serve/routes.ts"), "pong: true", 'pong: "edited"');
    const after = await until(async () => (await fetch(`${r.url}/api/ping`)).json(), (b) => b.pong === "edited");
    expect(after.pid).toBe(before.pid);
    expect(new URL(r.url).port).toBe(String(r.port));
    expect(alive(r.child.pid)).toBe(true);
    // The chat agent's turn continues and ends normally: a turn must exist.
    expect(await chatExists(r)).toBe(true);
  }));

test("12.4 adding a card updates an open page", () =>
  withServe({}, async (r) => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.goto(r.url);
      const add = await werkIn(r.dir, "add", "held-new", "--title", "Held new card", "--why", "because");
      expect(add.code).toBe(0);
      // No reload by the person: the open tab must show the card.
      await page.getByText("Held new card").first().waitFor({ timeout: 5000 });
      const draft = page.locator("textarea");
      expect(await draft.count()).toBeGreaterThan(0);
    } finally {
      await browser.close();
    }
  }));

test("12.5 a second serve is refused and stopping the parent stops the server", () =>
  withServe({ port: 0 }, async (r) => {
    const lock = JSON.parse(await Bun.file(join(r.dir, ".werk", "serve.lock")).text()) as { pid: number; port: number };
    expect(lock.port).toBe(r.port);
    const started = Date.now();
    const second = Bun.spawn(["bun", r.main, "serve", "--port", String(r.port)], { cwd: r.dir, stdout: "pipe", stderr: "pipe" });
    const [out, err, code] = await Promise.all([new Response(second.stdout).text(), new Response(second.stderr).text(), second.exited]);
    const waited = Date.now() - started;
    expect(code).not.toBe(0);
    expect(waited).toBeGreaterThan(1500);
    expect(waited).toBeLessThan(10000);
    const said = out + err;
    expect(said).toContain(`port ${r.port}`);
    expect(said).toContain(`process ${lock.pid}`);
    expect((await fetch(`${r.url}/api/ping`)).status).toBe(200);
    // The person kills the first werk serve process.
    r.child.kill("SIGKILL");
    await r.child.exited;
    const killed = Date.now();
    await until(async () => alive(lock.pid), (a) => !a, 1000);
    expect(Date.now() - killed).toBeLessThan(1000);
    expect(await fetch(`${r.url}/api/ping`).then(() => true, () => false)).toBe(false);
    // The person can serve the project again.
    const again = await startServe(r.main, r.dir, 0);
    try {
      expect((await fetch(`${again.url}/api/ping`)).status).toBe(200);
    } finally {
      again.child.kill("SIGKILL");
      await again.child.exited;
    }
  }));
