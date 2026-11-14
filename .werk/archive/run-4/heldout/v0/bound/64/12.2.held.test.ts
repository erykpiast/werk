import { expect, test } from "bun:test";
import { withMap } from "./bind-lib.ts";
import { expectChatPane, withServer } from "./held-lib.ts";

test("12.2 a request from another site or machine cannot start an agent", () =>
  withMap((dir) =>
    withServer(dir, async (base, page) => {
      expectChatPane(page);
      const token = /name="werk-token" content="([^"]+)"/.exec(page)?.[1] ?? "";
      const send = (headers: Record<string, string>) => fetch(`${base}/api/chat/send`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ text: "hello" }) });
      expect((await send({})).status).toBe(403);
      expect((await send({ host: "evil.example" })).status).toBe(403);
      const ok = await send({ "x-werk-token": token });
      expect(ok.status).toBeLessThan(300);
      expect((await fetch(`${base}/api/live`).then((r) => r.status))).toBe(200);
    }),
  ));
