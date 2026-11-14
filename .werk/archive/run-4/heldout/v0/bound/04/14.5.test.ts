import { expect, test } from "bun:test";
import { renderMarkdown } from "../server/render-markdown.ts";
import { requireUi } from "./ui-gate.ts";

const refs = { known: new Set(["ui-render", "ui-reflink"]), href: (id: string) => `#${id}` };

test("14.5 a tile shows references as text, and chat shows links", () => {
  const tile = document.createElement("div");
  tile.innerHTML = renderMarkdown("Link **ids** like ui-render");
  expect(tile.querySelector("strong")?.textContent).toBe("ids");
  expect(tile.querySelector("a")).toBeNull();
  expect(tile.textContent).toContain("ui-render");
  const chat = document.createElement("div");
  chat.innerHTML = renderMarkdown("Check ui-render.", refs);
  expect(chat.querySelector("a")?.textContent).toBe("#ui-render");
  expect(chat.querySelector("a")?.getAttribute("href")).toBe("#ui-render");
  // The tile on the map and the chat pane are what the person sees.
  requireUi("the map tile and the chat pane");
});
