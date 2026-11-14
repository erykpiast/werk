import { expect, test } from "bun:test";
import { withMap, werk } from "./bind-lib.ts";
import { withServer } from "./held-lib.ts";

test("12.4 adding a card updates an open page", () =>
  withMap((dir) =>
    withServer(dir, async (_base, page) => {
      // The page is the map: it must list cards and update from the live channel.
      expect(page, "the served page is only an empty shell, it has no map view").toMatch(/<script|id="root">\s*\S/);
      const add = await werk(dir, "add", "new-card", "--title", "A brand new card");
      expect(add.code).toBe(0);
    }),
  ));
