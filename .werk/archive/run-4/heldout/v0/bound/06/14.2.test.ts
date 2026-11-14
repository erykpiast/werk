import { expect, test } from "bun:test";
import { renderMarkdown } from "../server/render-markdown.ts";
import { requireUi } from "./ui-gate.ts";

const CODE = "function f() {\n    const x = 1;\n\t  return x;\n}";

test("14.2 code fences get colour by tag name, or stay plain", () => {
  const tags = ["ts", "TypeScript", "nosuchlang", ""];
  const body = tags.map((t) => `\`\`\`${t}\n${CODE}\n\`\`\``).join("\n\n");
  const root = document.createElement("div");
  root.innerHTML = renderMarkdown(body);
  const boxes = [...root.querySelectorAll(".code-box")];
  expect(boxes.length).toBe(4);
  boxes.forEach((box, i) => {
    expect(box.querySelector("pre")?.getAttribute("style") ?? "").toContain("overflow-x:auto");
    expect(box.querySelector("code")?.textContent).toBe(CODE);
    const tag = tags[i] as string;
    const label = box.querySelector(".code-tag");
    if (tag) expect(label?.textContent).toBe(tag);
    else expect(label).toBeNull();
    const coloured = box.querySelectorAll("[class^=tok-]").length > 0;
    expect(coloured).toBe(i < 2);
  });
  const chat = document.createElement("div");
  chat.innerHTML = renderMarkdown("look:\n```ts\nconst a = 1;");
  expect(chat.querySelector(".code-box")).not.toBeNull();
  // The chat pane itself is what the person sees.
  requireUi("the chat pane");
});
