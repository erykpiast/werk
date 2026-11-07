import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { CardPage, UpLink } from "./page";

test("the page holds the parent line above its parts", () => {
  const up = createElement(UpLink, { href: "/map/a", titleHtml: "<code>A</code>" });
  const { dom, server } = bothHtml(
    createElement(CardPage, { id: "b", up }, createElement("p", null, "part")),
  );
  expect(dom).toBe(server);
  expect(server).toContain('data-card="b"');
  expect(server).toContain('Up: <a href="/map/a"><span><code>A</code></span></a>');
  expect(server.indexOf("Up:")).toBeLessThan(server.indexOf("<p>part</p>"));
});
