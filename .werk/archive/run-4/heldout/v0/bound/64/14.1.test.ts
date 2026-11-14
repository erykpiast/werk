import { expect, test } from "bun:test";
import { renderMarkdown } from "../server/render-markdown.ts";

test("14.1 a script link stays plain text and a safe link stays a link", () => {
  const body = "[click me](javascript:alert(1))\n\n[docs](https://example.com/docs)";
  const root = document.createElement("div");
  root.innerHTML = renderMarkdown(body);
  expect(root.textContent).toContain("[click me](javascript:alert(1))");
  const anchors = [...root.querySelectorAll("a")];
  expect(anchors.map((a) => a.textContent)).toEqual(["docs"]);
  expect(anchors[0]?.getAttribute("href")).toBe("https://example.com/docs");
  expect(root.innerHTML).not.toContain('href="javascript');
});
