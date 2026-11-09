import { describe, expect, test } from "bun:test";
import { mergeAddOnly } from "./add-only-merge";

describe("mergeAddOnly", () => {
  test("two lines added at the end of a list are both kept", () => {
    expect(mergeAddOnly("a\nb\n", "a\nb\nours\n", "a\nb\ntheirs\n")).toBe("a\nb\nours\ntheirs\n");
  });

  test("additions in different places are both kept in place", () => {
    expect(mergeAddOnly("a\nb\n", "x\na\nb\n", "a\nb\ny\n")).toBe("x\na\nb\ny\n");
  });

  test("additions in the middle keep the base order", () => {
    expect(mergeAddOnly("a\nb\n", "a\nx\nb\n", "a\ny\nb\n")).toBe("a\nx\ny\nb\n");
  });

  test("the same line added on both sides is kept once", () => {
    expect(mergeAddOnly("a\n", "a\nsame\n", "a\nsame\n")).toBe("a\nsame\n");
  });

  test("a side that changed a base line stays a conflict", () => {
    expect(mergeAddOnly("a\nb\n", "a\nB\n", "a\nb\nc\n")).toBeUndefined();
    expect(mergeAddOnly("a\nb\n", "a\nb\nc\n", "a\nB\n")).toBeUndefined();
  });

  test("a side that removed a base line stays a conflict", () => {
    expect(mergeAddOnly("a\nb\n", "a\n", "a\nb\nc\n")).toBeUndefined();
  });

  test("a side that moved a base line stays a conflict", () => {
    expect(mergeAddOnly("a\nb\n", "b\na\n", "a\nb\nc\n")).toBeUndefined();
  });

  test("an empty base takes the lines of both sides", () => {
    expect(mergeAddOnly("", "x\n", "y\n")).toBe("x\ny\n");
  });

  test("a final line with no newline differs from the same line with one", () => {
    expect(mergeAddOnly("a\nb", "a\nb\nc\n", "a\nb")).toBeUndefined();
  });
});
