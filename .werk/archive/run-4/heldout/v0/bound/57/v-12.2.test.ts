import { expect, test } from "bun:test";
import { join } from "node:path";
import { addProject, folder, scratch, tokenOf, withHome, withServer, withTab } from "./b-lib.ts";

const send = (url: string, headers: Record<string, string>) =>
  fetch(`${url}/api/chat/send`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ text: "hello" }) });

/** A request with a Host that is not a loopback name, sent over the loopback address. */
async function rawSend(url: string, host: string, headers: Record<string, string>) {
  const { port } = new URL(url);
  const body = JSON.stringify({ text: "hello" });
  const lines = [`POST /api/chat/send HTTP/1.1`, `Host: ${host}`, `content-type: application/json`, `content-length: ${body.length}`, ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`), "connection: close", "", body];
  let text = "";
  await Bun.connect({
    hostname: "127.0.0.1",
    port: Number(port),
    socket: { open: (sock) => void sock.write(lines.join("\r\n")), data: (_s, d) => void (text += d.toString()), close() {}, error() {} },
  }).then(async () => {
    for (const end = Date.now() + 3000; Date.now() < end && !text.includes("\r\n"); ) await Bun.sleep(20);
  });
  return Number(text.match(/^HTTP\/1\.1 (\d+)/)?.[1]);
}

test("12.2 a request from another site or machine cannot start an agent", () =>
  scratch((root) =>
    withHome(async (home) => {
      const dir = join(root, "p");
      await folder(dir, []);
      await withServer(dir, home.env, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        const token = await tokenOf(s.url);
        // No token: refused.
        expect((await send(s.url, {})).status).toBe(403);
        // A Host that is not a loopback name: refused, even with the token.
        expect(await rawSend(s.url, "evil.example.com", { "x-werk-token": token })).toBe(403);
        // Reading the map without the token succeeds.
        expect((await fetch(`${s.url}/p/p/api/map`)).status).toBe(200);
        // The same message from the page, with its token, starts a turn.
        await withTab(address, async (page) => {
          await page.locator("textarea").first().fill("hello", { timeout: 3000 });
          await page.keyboard.press("Enter");
          await page.getByText("hello").first().waitFor({ timeout: 3000 });
        });
        expect((await send(s.url, { "x-werk-token": token })).status, "the chat message with the token starts no turn").toBeLessThan(300);
      });
    }),
  ));
