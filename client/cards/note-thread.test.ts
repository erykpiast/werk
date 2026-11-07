import { expect, test } from "bun:test";
import { createElement } from "react";
import { bothHtml } from "../../test/render";
import { NoteSection } from "./note-thread";

test("notes keep their order, a marker shows where the id begins again, earlier notes fade", () => {
  const { dom, server } = bothHtml(
    createElement(NoteSection, {
      items: [
        { kind: "note", by: "agent", earlier: true, html: "<p>first</p>" },
        { kind: "marker" },
        { kind: "note", by: "person", earlier: false, html: "<p>later</p>" },
      ],
    }),
  );
  expect(dom).toBe(server);
  expect(server.indexOf("Agent")).toBeLessThan(server.indexOf("You"));
  expect(server).toContain('data-part="marker"');
  expect(server.match(/data-earlier/g)).toHaveLength(1);
  expect(server).toContain("opacity-60");
});
