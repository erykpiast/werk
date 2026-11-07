import { describe, expect, test } from "bun:test";
import { findQuote, type QuoteLine, starts } from "./quote";

const line = (n: number, text: string, extra: Partial<QuoteLine> = {}): QuoteLine => ({
  n,
  spoken: true,
  speaker: "person",
  at: "t",
  session: "s",
  text,
  ...extra,
});

describe("starts", () => {
  test("counts overlapping starts", () => {
    expect(starts("aaa", "aa")).toEqual([0, 1]);
    expect(starts("abc", "x")).toEqual([]);
  });
});

describe("findQuote", () => {
  const lines = [line(3, "We pick a grid."), line(7, "the grid wins, and the grid is faster.")];

  test("words that occur once give the message and the span", () => {
    expect(findQuote(lines, "pick a grid")).toEqual({
      ok: true,
      n: 3,
      start: 3,
      end: 14,
      speaker: "person",
      at: "t",
      session: "s",
    });
  });

  test("a match in two messages refuses with their number", () => {
    expect(findQuote(lines, "grid")).toEqual({ ok: false, reason: "a match in 2 messages" });
  });

  test("two matches in one message refuse with their number", () => {
    expect(findQuote(lines, "the grid")).toEqual({ ok: false, reason: "2 matches in message 7" });
  });

  test("overlapping starts count as two matches", () => {
    expect(findQuote([line(0, "aaa")], "aa")).toEqual({
      ok: false,
      reason: "2 matches in message 0",
    });
  });

  test("no match and empty words refuse", () => {
    expect(findQuote(lines, "zebra")).toMatchObject({ ok: false });
    expect(findQuote(lines, "")).toMatchObject({ ok: false });
  });

  test("a line that is not spoken holds no quote", () => {
    expect(findQuote([line(0, "seat", { spoken: false })], "seat")).toMatchObject({ ok: false });
  });

  for (const field of ["speaker", "at", "session"] as const) {
    test(`a match in a line with no ${field} refuses`, () => {
      const result = findQuote([line(2, "seat", { [field]: "" })], "seat");
      expect(result).toMatchObject({ ok: false });
      expect(JSON.stringify(result)).toContain("message 2");
    });
  }
});
