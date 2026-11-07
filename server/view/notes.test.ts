import { describe, expect, test } from "bun:test";
import { buildMap, decidedCard } from "../../test/map-build";
import { renderNotes } from "./notes";

describe("renderNotes", () => {
  const map = buildMap([...decidedCard("s"), ...decidedCard("i")]);
  map.notes.push({ seq: 1, id: "i", by: "agent", text: "see #s now" });
  map.markers.push({ id: "i", seq: 2 });
  map.notes.push({ seq: 3, id: "i", by: "person", text: "later" });

  test("a note renders with live references, by its author, in log order", () => {
    const html = renderNotes(map, "i");
    expect(html).toContain("<h2>Notes</h2>");
    expect(html).toContain('href="/v/map/s"');
    expect(html.indexOf("Agent")).toBeLessThan(html.indexOf("You"));
  });

  test("a marker shows where the id begins again, and earlier notes read as earlier", () => {
    const html = renderNotes(map, "i");
    expect(html).toContain('data-part="marker"');
    expect(html.match(/data-earlier/g)?.length).toBe(1);
  });

  test("a card with no notes has no section", () => {
    expect(renderNotes(map, "s")).toBe("");
  });
});
