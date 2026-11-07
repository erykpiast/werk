import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { Tag, type TagProps } from "./tag";

/** A tag with its text; the cast lets the text come as the child, as JSX gives it. */
const tag = (props: Omit<TagProps, "children">, text: string) =>
  bothHtml(createElement(Tag, props as TagProps, text));

test("a tag keeps one line and carries its full text in the title attribute", () => {
  const { dom, server } = tag({ name: "kind" }, "card");
  expect(dom).toBe(server);
  expect(server).toContain('data-tag="kind" title="card"');
  expect(server).toContain("truncate");
});

test("a tag with an explanation shows it as the title", () => {
  const { server } = tag({ name: "postponed", title: "The work waits." }, "postponed");
  expect(server).toContain('title="The work waits."');
  expect(server).toContain("bg-border");
});

test("the id tag is a button that copies the id, and a stale tag uses the stale role", () => {
  const id = tag({ name: "id", copy: "checkout" }, "checkout").server;
  expect(id).toContain("<button");
  expect(id).toContain('data-copy="checkout"');
  expect(id).toContain('title="Copy checkout"');
  expect(tag({ name: "stale" }, "stale").server).toContain("border-mark-stale");
  const removal = tag({ name: "proposed", tone: "proposed-removal" }, "proposed").server;
  expect(removal).toContain("text-mark-removal");
});
