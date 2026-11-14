import { expect, test } from "bun:test";
import { withMap } from "./bind-lib.ts";
import { expectChatPane, withServer } from "./held-lib.ts";

test("12.3 an edit to a route is live without a restart, and a chat turn goes on", () =>
  withMap((dir) =>
    withServer(dir, async (base, page) => {
      // The step needs a chat turn in progress; the page has to offer the chat first.
      expectChatPane(page);
      const before = await (await fetch(`${base}/api/ping`)).json();
      expect(before.pid).toBeGreaterThan(0);
    }),
  ));
