import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { Offline } from "./offline";

test("the failed state says that the page reconnects on its own", () => {
  const { dom, server } = bothHtml(createElement(Offline));
  expect(dom).toBe(server);
  expect(server).toContain('role="status"');
  expect(server).toContain('data-part="offline"');
  expect(server).toContain("reconnects on its own");
});
