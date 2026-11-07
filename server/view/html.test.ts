import { expect, test } from "bun:test";
import { escapeHtml } from "./html";

test("escapeHtml escapes the characters that open markup or end an attribute", () => {
  expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
    "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;",
  );
  expect(escapeHtml("plain")).toBe("plain");
});
