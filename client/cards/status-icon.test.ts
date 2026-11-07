import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { type IconKind, StatusIcon } from "./status-icon";

const KINDS: IconKind[] = ["open", "proto", "decided", "option", "source", "excerpt"];

test("each status and each kind of node has its own icon and a role colour", () => {
  const seen = new Set<string>();
  for (const kind of KINDS) {
    const { dom, server } = bothHtml(createElement(StatusIcon, { kind }));
    expect(dom).toBe(server);
    expect(server).toContain(`data-icon="${kind}"`);
    seen.add(server);
  }
  expect(seen.size).toBe(KINDS.length);
});

test("open is an amber ring, proto a violet half disc, decided a green disc with a check", () => {
  const html = (kind: IconKind) => bothHtml(createElement(StatusIcon, { kind })).server;
  expect(html("open")).toContain("text-status-open");
  expect(html("proto")).toContain("text-status-proto");
  expect(html("proto")).toContain("<path");
  expect(html("decided")).toContain("text-status-decided");
  expect(html("decided")).toContain("stroke-surface");
});

test("the icon adds a class given by the caller", () => {
  const { server } = bothHtml(createElement(StatusIcon, { kind: "open", className: "mt-1" }));
  expect(server).toContain("mt-1");
});
