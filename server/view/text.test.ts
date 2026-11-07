import { expect, test } from "bun:test";
import { buildMap, openCard } from "../../test/map-build";
import { renderLine, renderText } from "./text";

const map = buildMap(openCard("a"));

test("block text links a known id into the page and shows an unsafe link as text", () => {
  const html = renderText(map, "[x](javascript:alert(1)) and #what and #nope\n\n```js\nlet a\n```");
  expect(html).toContain('<a class="ref" href="/v/map/what"><code>#what</code></a>');
  expect(html).not.toContain('<a href="javascript');
  expect(html).toContain("[x](javascript:alert(1))");
  expect(html).toContain("<pre");
  expect(html).not.toContain('href="/v/map/nope"');
});

test("a line renders a backtick span as code and links nothing", () => {
  const html = renderLine("Use `x` with [a](https://x.test) and #what");
  expect(html).toContain("<code>x</code>");
  expect(html).not.toContain("<a");
});
