import { describe, expect, test } from "bun:test";
import { buildRuleTitles, type FoldedCard, formatBuildRuleTitles } from "./build-rule-titles";

const card = (id: string, status: string, parent?: string, extra: Partial<FoldedCard> = {}) => ({
  id,
  title: `Title of ${id}`,
  status,
  parent,
  ...extra,
});

describe("buildRuleTitles", () => {
  test("lists decided cards under how and leaves out an open one", () => {
    const cards = [
      card("what", "decided"),
      card("how", "decided"),
      card("req", "decided", "what"),
      card("b", "decided", "how"),
      card("d", "open", "how"),
      card("e", "decided", "d"),
    ];
    expect(buildRuleTitles({ cards }).map((r) => r.id)).toEqual(["b", "e"]);
  });

  test("leaves out ghosts, removed cards and cards outside how", () => {
    const cards = [
      card("how", "decided"),
      card("g", "decided", "how", { ghost: true }),
      card("r", "decided", "how", { removed: true }),
      card("x", "decided", "elsewhere"),
    ];
    expect(buildRuleTitles({ cards })).toEqual([]);
  });

  test("survives a parent cycle", () => {
    const cards = [
      card("a", "decided", "b"),
      card("b", "decided", "a"),
      card("c", "decided", "how"),
    ];
    expect(buildRuleTitles({ cards }).map((r) => r.id)).toEqual(["c"]);
  });
});

describe("formatBuildRuleTitles", () => {
  test("is empty with no title", () => {
    expect(formatBuildRuleTitles([])).toBe("");
  });

  test("lists one line per title", () => {
    const text = formatBuildRuleTitles([{ id: "b", title: "Tests run first" }]);
    expect(text).toContain("- #b — Tests run first");
  });
});
