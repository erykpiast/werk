import { expect, test } from "bun:test";
import { renderMarkdown } from "../server/render-markdown.ts";

const refs = { known: new Set(["ui-render"]), href: (id: string) => `#${id}` };

test("14.4 ids stay text in headings, fences, URLs and commands; a full stop stays outside", () => {
  const body = [
    "## About ui-render",
    "```\nui-render\n```",
    "https://example.com/page#ui-render",
    "`ui-render` and `git log ui-render`",
    "Built by ui-render. xui-render",
  ].join("\n\n");
  const root = document.createElement("div");
  root.innerHTML = renderMarkdown(body, refs);
  expect(root.querySelector("h2 a")).toBeNull();
  expect(root.querySelector(".code-box a")).toBeNull();
  const paras = [...root.querySelectorAll("p")];
  expect(paras[0]?.querySelector("a")).toBeNull();
  expect(paras[0]?.textContent).toBe("https://example.com/page#ui-render");
  const codes = paras[1]?.querySelectorAll("code") ?? [];
  expect(paras[1]?.querySelectorAll("a").length).toBe(1);
  expect(paras[1]?.querySelector("a")?.textContent).toBe("#ui-render");
  const plain = [...codes].find((c) => c.textContent === "git log ui-render");
  expect(plain).toBeDefined();
  expect(plain?.closest("a")).toBeNull();
  const sentence = paras[2] as Element;
  expect(sentence.querySelectorAll("a").length).toBe(1);
  expect(sentence.querySelector("a")?.textContent).toBe("#ui-render");
  expect(sentence.textContent).toBe("Built by #ui-render. xui-render");
});
