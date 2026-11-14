import { expect, test } from "bun:test";
import { renderMarkdown } from "../server/render-markdown.ts";
import { requireUi } from "./ui-gate.ts";

const refs = { known: new Set(["ui-render", "what"]), href: (id: string) => `#${id}` };

test("14.3 card ids link only when the map can open the card", () => {
  const root = document.createElement("div");
  root.innerHTML = renderMarkdown("See ui-render, #what, what, and map-remove.", refs);
  const links = [...root.querySelectorAll("a")];
  expect(links.map((a) => a.textContent)).toEqual(["#ui-render", "#what"]);
  expect(links[0]?.getAttribute("href")).toBe("#ui-render");
  for (const a of links) expect(a.querySelector("code")).not.toBeNull();
  expect(root.textContent).toBe("See #ui-render, #what, what, and map-remove.");
  // A click on the link must open the card on the page.
  requireUi("the card page that opens #ui-render");
});
