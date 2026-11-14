import { expect, test } from "bun:test";
import { renderMarkdown } from "../server/render-markdown.ts";
import { requireUi } from "./ui-gate.ts";

// The renderer is checked first; the person opens a page, so the step also needs a server and a page.
const CODE = "function f() {\n    const x = 1;\n\t  return x;\n}";

test("14.2 code fences get colour by tag name, or stay plain", () => {
  const tags = ["ts", "TypeScript", "nosuchlang", ""];
  const root = document.createElement("div");
  root.innerHTML = renderMarkdown(tags.map((t) => `\`\`\`${t}\n${CODE}\n\`\`\``).join("\n\n"));
  const boxes = [...root.querySelectorAll(".code-box")];
  expect(boxes.length).toBe(4);
  boxes.forEach((box, i) => {
    expect(box.querySelector("pre")?.getAttribute("style") ?? "").toContain("overflow-x:auto");
    expect(box.querySelector("code")?.textContent).toBe(CODE);
    const tag = tags[i] as string;
    if (tag) expect(box.querySelector(".code-tag")?.textContent).toBe(tag);
    else expect(box.querySelector(".code-tag")).toBeNull();
    expect(box.querySelectorAll("[class^=tok-]").length > 0).toBe(i < 2);
  });
  const chat = document.createElement("div");
  chat.innerHTML = renderMarkdown("look:\n```ts\nconst a = 1;");
  expect(chat.querySelector(".code-box")).not.toBeNull();
  requireUi("the card page and the chat pane");
});

test("14.3 card ids link only when the map can open the card", () => {
  const refs = { known: new Set(["ui-render", "what"]), href: (id: string) => `#${id}` };
  const root = document.createElement("div");
  root.innerHTML = renderMarkdown("See ui-render, #what, what, and map-remove.", refs);
  const links = [...root.querySelectorAll("a")];
  expect(links.map((a) => a.textContent)).toEqual(["#ui-render", "#what"]);
  for (const a of links) expect(a.querySelector("code")).not.toBeNull();
  expect(root.textContent).toBe("See #ui-render, #what, what, and map-remove.");
  requireUi("the card page where a click on #ui-render opens the card");
});

test("14.5 a tile shows references as text, and chat shows links", () => {
  const refs = { known: new Set(["ui-render", "ui-reflink"]), href: (id: string) => `#${id}` };
  const tile = document.createElement("div");
  tile.innerHTML = renderMarkdown("Link **ids** like ui-render");
  expect(tile.querySelector("strong")?.textContent).toBe("ids");
  expect(tile.querySelector("a")).toBeNull();
  expect(tile.textContent).toContain("ui-render");
  const chat = document.createElement("div");
  chat.innerHTML = renderMarkdown("Check ui-render.", refs);
  expect(chat.querySelector("a")?.textContent).toBe("#ui-render");
  requireUi("the map tile and the chat pane");
});
