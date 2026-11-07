import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { NotFound } from "./not-found";

test("the page names the id, escaped, and links the home", () => {
  const { dom, server } = bothHtml(createElement(NotFound, { id: "<x>", home: "/map" }));
  expect(dom).toBe(server);
  expect(server).toContain("Card not found");
  expect(server).toContain("&lt;x&gt;");
  expect(server).toContain('href="/map"');
});
