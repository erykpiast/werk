import { expect, test } from "bun:test";
import { withMap } from "./bind-lib.ts";
import { expectChatPane, withServer } from "./held-lib.ts";
import { renderMarkdown } from "../server/render-markdown.ts";

const CODE = "function f() {\n    const x = 1;\n\t  return x;\n}";

test("14.2 code fences get colour by tag name, or stay plain", () =>
  withMap((dir) =>
    withServer(dir, async (_base, page) => {
      const tags = ["ts", "TypeScript", "nosuchlang", ""];
      const root = document.createElement("div");
      root.innerHTML = renderMarkdown(tags.map((t) => `\`\`\`${t}\n${CODE}\n\`\`\``).join("\n\n"));
      const boxes = [...root.querySelectorAll(".code-box")];
      expect(boxes.length).toBe(4);
      boxes.forEach((box, i) => {
        expect(box.querySelector("pre")?.getAttribute("style") ?? "").toContain("overflow-x:auto");
        expect(box.querySelector("code")?.textContent).toBe(CODE);
        expect(box.querySelectorAll("[class^=tok-]").length > 0).toBe(i < 2);
      });
      // The person opens the card and the chat in the browser: the served page must show them.
      expect(page, "the served page has no card view").toMatch(/<script|id="root">\s*\S/);
      expectChatPane(page);
    }),
  ));
