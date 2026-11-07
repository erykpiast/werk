import { describe, expect, test } from "bun:test";
import type { StaleMark } from "./marks";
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
});
