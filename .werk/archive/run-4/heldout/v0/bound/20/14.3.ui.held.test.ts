import { expect, test } from "bun:test";
import { withMap } from "./bind-lib.ts";
import { withServer } from "./held-lib.ts";
import { renderMarkdown } from "../server/render-markdown.ts";

test("14.3 card ids link only when the map can open the card", () =>
  withMap((dir) =>
    withServer(dir, async (_base, page) => {
      const refs = { known: new Set(["ui-render", "what"]), href: (id: string) => `#${id}` };
      const root = document.createElement("div");
      root.innerHTML = renderMarkdown("See ui-render, #what, what, and map-remove.", refs);
      expect([...root.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["#ui-render", "#what"]);
      expect(page, "the served page has no card page to click through").toMatch(/<script|id="root">\s*\S/);
    }),
  ));
