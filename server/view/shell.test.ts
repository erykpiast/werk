import { expect, test } from "bun:test";
import { injectMeta } from "./shell";

const meta = { token: "t0k", project: 'a"b' };

test("the token and the project name come first in the head, before any script", () => {
  const html = injectMeta('<html><head lang="x"><script src="a.js"></script></head></html>', meta);
  expect(html.indexOf("werk-token")).toBeLessThan(html.indexOf("<script"));
  expect(html).toContain('<meta name="werk-token" content="t0k" />');
  expect(html).toContain('<meta name="werk-project" content="a&quot;b" />');
});

test("a page with no head still gets the tags first", () => {
  expect(injectMeta("<p>x</p>", meta).startsWith('<meta name="werk-token"')).toBe(true);
});
