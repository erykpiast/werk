import { describe, expect, test } from "bun:test";
import { bodyOf, formatOps, inlineDiff, resolveOps, splitBlocks, wordDiff } from "./block-diff";

describe("splitBlocks", () => {
  test("splits on blank lines and keeps a fenced block whole", () => {
    expect(splitBlocks("a\nb\n\n\nc")).toEqual(["a\nb", "c"]);
    expect(splitBlocks("x\n\n```\none\n\ntwo\n```\n\ny")).toEqual([
      "x",
      "```\none\n\ntwo\n```",
      "y",
    ]);
    expect(splitBlocks("")).toEqual([]);
  });
});

describe("resolveOps", () => {
  const body = "A one\n\nB two\n\nB two";

  test("kept, elaborated, new and removed spell the new body; equal blocks need one op each", () => {
    const resolved = resolveOps(body, [
      { tag: "kept", old: "A one" },
      { tag: "elaborated", old: "B two", new: "B two, more" },
      { tag: "removed", old: "B two" },
      { tag: "new", new: "C three" },
    ]);
    expect(resolved.ok).toBe(true);
    if (resolved.ok) expect(resolved.body).toBe("A one\n\nB two, more\n\nC three");
  });

  test("a block in no operation is refused and listed", () => {
    const resolved = resolveOps(body, [
      { tag: "kept", old: "A one" },
      { tag: "kept", old: "B two" },
    ]);
    expect(resolved).toMatchObject({ ok: false, atRisk: ["B two"] });
    const two = resolveOps("A\n\nB", []);
    expect(two).toMatchObject({ ok: false, atRisk: ["A", "B"] });
    expect(two.ok === false && two.reason).toContain("2 blocks");
  });

  test("a quote that matches no block shows as removed plus new", () => {
    const resolved = resolveOps("A one", [
      { tag: "kept", old: "A one" },
      { tag: "elaborated", old: "X", new: "Y" },
      { tag: "kept", old: "Z" },
      { tag: "removed", old: "W" },
    ]);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.ops).toEqual([
      { tag: "kept", old: "A one" },
      { tag: "removed", old: "X", unmatched: true },
      { tag: "new", new: "Y" },
      { tag: "removed", old: "Z", unmatched: true },
      { tag: "new", new: "Z" },
      { tag: "removed", old: "W", unmatched: true },
    ]);
    expect(resolved.body).toBe("A one\n\nY\n\nZ");
  });

  test("a malformed list or operation is refused", () => {
    expect(resolveOps("", "x")).toMatchObject({ ok: false });
    const rules = (ops: unknown[]) => {
      const r = resolveOps("A", ops);
      return r.ok ? "" : r.reason;
    };
    expect(rules([1])).toContain("not an object");
    expect(rules([{ tag: "swap" }])).toContain("a tag is one of");
    expect(rules([{ tag: "kept" }])).toContain("old text");
    expect(rules([{ tag: "new" }])).toContain("new text");
    expect(rules([{ tag: "new", old: "a", new: "b" }])).toContain("no old text");
    expect(rules([{ tag: "kept", old: "A", new: "b" }])).toContain("no new text");
  });
});

describe("formatOps", () => {
  test("marks only the changed words inside an elaborated block", () => {
    expect(wordDiff("Seats are counted monthly.", "Seats are counted each calendar month.")).toBe(
      "Seats are counted [-monthly-]{+each calendar month+}.",
    );
    expect(wordDiff("same", "same")).toBe("same");
    expect(wordDiff("a b", "a b c")).toBe("a b{+ c+}");
  });

  test("prints removed text in [- -] and added text in {+ +}, block by block", () => {
    const ops = [
      { tag: "kept" as const, old: "same" },
      { tag: "elaborated" as const, old: "was", new: "is" },
      { tag: "removed" as const, old: "gone" },
      { tag: "new" as const, new: "fresh" },
    ];
    expect(formatOps(ops)).toEqual(["same", "", "[-was-]{+is+}", "", "[-gone-]", "", "{+fresh+}"]);
    expect(bodyOf(ops)).toBe("same\n\nis\n\nfresh");
    expect(inlineDiff("a", "a")).toBe("a");
    expect(inlineDiff(undefined, "b")).toBe("{+b+}");
  });
});
