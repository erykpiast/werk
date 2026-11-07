import { describe, expect, test } from "bun:test";
import type { StaleMark } from "./marks";
import type { PausedMark } from "./pause";
import { traceHeader, traceLines, traceLink } from "./trace";

const mark: StaleMark = {
  kind: "stale",
  card: "y",
  origin: "x",
  reason: "invalidated",
  why: "Charging moves to usage.",
  date: "2026-10-10",
  at: 5,
  link: { type: "depends_on", from: "y", to: "x", why: "y bills what x charges" },
};

describe("trace", () => {
  test("a depends_on mark prints header, the text of the change and the link with its reason", () => {
    expect(traceLines(mark)).toEqual([
      "STALE from #x, invalidated, 2026-10-10",
      "  Charging moves to usage.",
      "  y -> x: y bills what x charges",
    ]);
    expect(traceHeader(mark)).toBe("STALE from #x, invalidated, 2026-10-10");
  });

  test("a change typed with no text leaves the text line out, and a refines link says so", () => {
    const child: StaleMark = {
      ...mark,
      why: " ",
      reason: "rejected",
      link: { type: "refines", from: "y", to: "x", why: "" },
    };
    expect(traceLines(child)).toEqual([
      "STALE from #x, rejected, 2026-10-10",
      "  y -> x (refines)",
    ]);
    expect(traceLink(child)).toBe("y -> x (refines)");
  });

  test("a paused mark prints the cards between, nearest first, and the last hop", () => {
    const paused: PausedMark = {
      kind: "paused",
      card: "q",
      origin: "p",
      reason: "postponed",
      why: "",
      date: "2026-10-10",
      at: 5,
      via: ["m", "r"],
      lastHop: "depends_on",
    };
    expect(traceLines(paused)).toEqual([
      "PAUSED from #p, postponed, 2026-10-10",
      "  via m, r (nearest to p first)",
      "  last hop: depends_on",
    ]);
    expect(traceLines({ ...paused, via: [] })).toEqual([
      "PAUSED from #p, postponed, 2026-10-10",
      "  last hop: depends_on",
    ]);
  });
});
