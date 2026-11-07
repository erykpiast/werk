import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { Html } from "./html";

test("the element holds the given HTML as its content, in a span unless it is a div", () => {
  const span = bothHtml(createElement(Html, { html: "Use <code>x</code>", title: "t" }));
  expect(span.dom).toBe(span.server);
  expect(span.server).toBe('<span title="t">Use <code>x</code></span>');
  const div = bothHtml(createElement(Html, { as: "div", html: "<p>a</p>", className: "c" }));
  expect(div.server).toBe('<div class="c"><p>a</p></div>');
});
