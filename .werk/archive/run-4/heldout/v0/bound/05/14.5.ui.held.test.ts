import { expect, test } from "bun:test";
import { withMap } from "./bind-lib.ts";
import { expectChatPane, withServer } from "./held-lib.ts";
import { renderMarkdown } from "../server/render-markdown.ts";

test("14.5 a tile shows references as text, and chat shows links", () =>
  withMap((dir) =>
    withServer(dir, async (_base, page) => {
      const tile = document.createElement("div");
      tile.innerHTML = renderMarkdown("Link **ids** like ui-render");
      expect(tile.querySelector("strong")?.textContent).toBe("ids");
      expect(tile.querySelector("a")).toBeNull();
      expect(page, "the served page has no map with tiles").toMatch(/<script|id="root">\s*\S/);
      expectChatPane(page);
    }),
  ));
