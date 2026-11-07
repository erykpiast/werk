import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { BodyDiff, type DiffBlockProps, Marked, ReasonMark } from "./diff";

test("an added word is blue and a removed word is red and struck, in role colours", () => {
  const { dom, server } = bothHtml(
    createElement(Marked, { parts: { head: "a ", removed: "quick", added: "slow", tail: " fox" } }),
  );
  expect(dom).toBe(server);
  expect(server).toContain("bg-mark-proposed-bg");
  expect(server).toContain("text-mark-removal line-through");
  expect(server).toMatch(/^a <del[^>]*>quick<\/del><ins[^>]*>slow<\/ins> fox$/);
});

test("a reason with no old words shows only the new ones", () => {
  const html = bothHtml(createElement(ReasonMark, { old: "", next: "new" })).server;
  expect(html).not.toContain("<del");
  expect(html).toContain(">new</ins>");
});

test("each block keeps its kind: kept plain, new blue, removed struck, elaborated marked", () => {
  const blocks: DiffBlockProps[] = [
    { tag: "kept", html: "<p>stays</p>" },
    { tag: "new", lines: [{ added: "fresh" }] },
    { tag: "removed", lines: [{ removed: "gone" }] },
    {
      tag: "elaborated",
      lines: [{ parts: { head: "one ", removed: "two", added: "three", tail: "" } }],
    },
  ];
  const { dom, server } = bothHtml(createElement(BodyDiff, { blocks }));
  expect(dom).toBe(server);
  for (const kind of ["kept", "added", "removed", "elaborated"]) {
    expect(server).toContain(`data-block="${kind}"`);
  }
  expect(server).toContain("inline-block");
});
