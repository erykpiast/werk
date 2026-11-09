import { describe, expect, test } from "bun:test";
import { renumber } from "./renumber";

const file = (name: string, blockedBy = "") => ({
  name,
  text: `title: T\nblocked_by: ${blockedBy}\n`,
});

describe("renumber", () => {
  test("moved files take the numbers after the highest, in their old order", () => {
    const out = renumber([file("03-b.md"), file("01-a.md")], new Set(), 5);
    expect(out.map((o) => [o.from, o.file.name])).toEqual([
      ["01-a.md", "06-a.md"],
      ["03-b.md", "07-b.md"],
    ]);
  });

  test("a kept file stays and a blocker that moved is followed", () => {
    const out = renumber(
      [file("1-a.md"), file("2-b.md", "1"), file("3-c.md", "1, 2")],
      new Set([1]),
      3,
    );
    expect(out.map((o) => o.from)).toEqual(["2-b.md", "3-c.md"]);
    expect(out[0]?.file.text).toContain("blocked_by: 1");
    expect(out[1]?.file.text).toContain("blocked_by: 1, 4");
  });

  test("a file with no number is left alone", () => {
    expect(renumber([file("notes.md")], new Set(), 3)).toEqual([]);
  });
});
