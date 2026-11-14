import { expect, test } from "bun:test";
import { addProject, chatSend, fakeAgent, tokenOf, withHome, withMap, withServer, withTab } from "./bind2-lib.ts";

const send = (url: string, headers: Record<string, string>) =>
  fetch(`${url}/api/chat/send`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ text: "hello" }) });

test("12.2 a request from another site or machine cannot start an agent", () =>
  withMap((dir) =>
    withHome(async (home) => {
      const agent = fakeAgent(dir, { chat: { replies: [[{ event: { type: "result" } }]] } });
      await withServer(dir, { ...home.env, ...agent.env }, async (s) => {
        const address = await addProject(s.url, home, dir, "p");
        const token = await tokenOf(s.url);
        await withTab(address, async (page) => {
          expect((await send(s.url, {})).status).toBe(403);
          expect((await send(s.url, { "x-werk-token": token, host: "evil.example.com" })).status).toBe(403);
          await Bun.sleep(500);
          expect(agent.launches().length, "no agent turn starts from a refused request").toBe(0);
          // The same message from the page, with its token, starts an agent turn.
          await chatSend(page, "hello from the page");
          for (const end = Date.now() + 8000; agent.launches().length === 0 && Date.now() < end; ) await Bun.sleep(100);
          expect(agent.launches().length).toBeGreaterThan(0);
        });
        expect((await fetch(`${s.url}/p/p/api/map`)).status).toBe(200);
      });
    }),
  ));
