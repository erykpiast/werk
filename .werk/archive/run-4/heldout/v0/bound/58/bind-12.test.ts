import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withAppCopy } from "../tests/helpers/app-copy.ts";
import {
  alive,
  MAIN,
  startServe,
  stop,
  tokenOf,
  until,
  werkIn,
  withMap,
  withTab,
} from "./bind-serve.ts";

const CHAT = "/api/chat";
const send = (url: string, headers: Record<string, string>) =>
  fetch(`${url}${CHAT}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ text: "hello" }),
  });

/** The pane of the conversation on the page; absent while the page has no chat. */
const conversation = async (url: string) => {
  const html = await (await fetch(url)).text();
  if (!/chat/i.test(html))
    throw new Error(
      "the page has no chat pane, so no live conversation is on screen",
    );
};

test("12.1 a failing request does not stop the server", () =>
  withAppCopy((app) =>
    withMap(async (dir) => {
      const run = await startServe(
        join(app, "server/cli/main.ts"),
        dir,
        ["--port", "0"],
        ["--hot"],
      );
      try {
        expect((await fetch(run.url)).status).toBe(200);
        const routes = join(app, "server/serve/routes.ts");
        writeFileSync(
          routes,
          readFileSync(routes, "utf8").replace(
            'if (url.pathname === "/api/ping")',
            'if (url.pathname === "/api/boom") throw new Error("boom");\n    if (url.pathname === "/api/ping")',
          ),
        );
        const failed = await until(
          () => fetch(`${run.url}/api/boom`),
          (r) => r.status !== 404,
        );
        expect(failed.status).toBe(500);
        const reload = await fetch(run.url);
        expect(reload.status).toBe(200);
        expect(await reload.text()).toContain("werk-token");
        await conversation(run.url);
      } finally {
        await stop(run);
      }
    }),
  ));

test("12.2 a request from another site or machine cannot start an agent", () =>
  withMap(async (dir) => {
    const run = await startServe(MAIN, dir);
    try {
      const token = await tokenOf(run.url);
      const noToken = await send(run.url, {});
      expect(noToken.status).toBe(403);
      const badHost = await send(run.url, {
        "x-werk-token": token,
        host: "evil.example.com",
      });
      expect(badHost.status).toBe(403);
      expect((await fetch(`${run.url}/api/ping`)).status).toBe(200);
      // The same message from the page, with its token, starts an agent turn.
      const ok = await send(run.url, { "x-werk-token": token });
      expect(ok.status).toBeLessThan(300);
    } finally {
      await stop(run);
    }
  }));

test("12.3 an edit to a route is live without a restart", () =>
  withAppCopy((app) =>
    withMap(async (dir) => {
      const run = await startServe(
        join(app, "server/cli/main.ts"),
        dir,
        ["--port", "0"],
        ["--hot"],
      );
      try {
        const token = await tokenOf(run.url);
        const before = await (await fetch(`${run.url}/api/ping`)).json();
        // The chat agent is in the middle of a turn.
        const turn = await send(run.url, { "x-werk-token": token });
        const routes = join(app, "server/serve/routes.ts");
        writeFileSync(
          routes,
          readFileSync(routes, "utf8").replace("pong: true", 'pong: "edited"'),
        );
        const after = await until(
          async () => (await fetch(`${run.url}/api/ping`)).json(),
          (body) => body.pong === "edited",
        );
        expect(after.pid).toBe(before.pid);
        expect(alive(after.pid)).toBe(true);
        expect(turn.status).toBeLessThan(300);
        await conversation(run.url);
      } finally {
        await stop(run);
      }
    }),
  ));

test("12.4 adding a card updates an open page", () =>
  withMap(async (dir) => {
    const run = await startServe(MAIN, dir);
    try {
      await withTab(run.url, async (page) => {
        const draft = page.locator("textarea, [contenteditable]").first();
        await draft.fill("an unsent draft", { timeout: 3000 });
        const added = await werkIn(
          dir,
          "add",
          "fresh-card",
          "--title",
          "Brand new card",
          "--why",
          "why",
        );
        expect(added.code).toBe(0);
        await page
          .getByText("Brand new card")
          .first()
          .waitFor({ timeout: 5000 });
        expect(await draft.inputValue()).toBe("an unsent draft");
      });
    } finally {
      await stop(run);
    }
  }));

test("12.5 a second serve is refused and stopping the parent stops the server", () =>
  withMap(async (dir) => {
    const probe = Bun.serve({ port: 0, fetch: () => new Response("") });
    const port = probe.port as number;
    probe.stop(true);
    const first = await startServe(MAIN, dir, ["--port", String(port)]);
    try {
      expect(first.port).toBe(port);
      const ping = await (await fetch(`${first.url}/api/ping`)).json();
      const began = Date.now();
      const second = await werkIn(dir, "serve", "--port", String(port));
      const waited = Date.now() - began;
      expect(second.code).not.toBe(0);
      expect(waited).toBeGreaterThanOrEqual(1500);
      expect(second.err).toContain(`port ${port}`);
      expect(second.err).toContain(`process ${ping.pid}`);
      expect((await fetch(`${first.url}/api/ping`)).status).toBe(200);

      first.child.kill("SIGKILL");
      await first.child.exited;
      const killed = Date.now();
      await until(
        async () =>
          fetch(`${first.url}/api/ping`).then(
            () => false,
            () => true,
          ),
        (gone) => gone,
        3000,
      );
      expect(Date.now() - killed).toBeLessThan(1000);
      const again = await startServe(MAIN, dir, ["--port", String(port)]);
      await stop(again);
    } finally {
      first.child.kill("SIGKILL");
    }
  }));
