import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { CardLoading } from "./loading";

test("the loading placeholder has the shape of the card page and no text", () => {
  const { dom, server } = bothHtml(createElement(CardLoading));
  expect(dom).toBe(server);
  expect(server).toContain('data-view="loading"');
  expect(server).toContain('aria-busy="true"');
  for (const part of ["skeleton-hero", "skeleton-kill", "skeleton-tiles"]) {
    expect(server).toContain(`data-part="${part}"`);
  }
  expect(server.replace(/<[^>]*>/g, "")).toBe("");
});
