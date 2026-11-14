import { expect, test } from "bun:test";
import { withMap } from "./bind-lib.ts";
import { expectChatPane, withServer } from "./held-lib.ts";

test("12.1 a failing request does not stop the server", () =>
  withMap((dir) =>
    withServer(dir, async (base, page) => {
      expectChatPane(page);
      // The person triggers a request that fails: the server answers with a server error, and the page reloads.
      const bad = await fetch(`${base}/api/fail`);
      expect(bad.status).toBe(500);
      const again = await fetch(`${base}/`);
      expect(again.status).toBe(200);
      expect(await again.text()).toMatch(/<textarea|data-chat|id="chat"/);
    }),
  ));
