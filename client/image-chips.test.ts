import { describe, expect, test } from "bun:test";
import {
  type Chip,
  dropToken,
  insertToken,
  MAX_IMAGE_BYTES,
  sendable,
  sizeReason,
} from "./image-chips";

describe("insertToken", () => {
  test("puts the token at the caret and moves the caret after it", () => {
    expect(insertToken("ab", 1, 1)).toEqual({ draft: "a[Image #1]b", caret: 11 });
  });
  test("keeps the caret inside the draft", () => {
    expect(insertToken("ab", 99, 2).draft).toBe("ab[Image #2]");
    expect(insertToken("ab", -3, 1).draft).toBe("[Image #1]ab");
  });
});

describe("dropToken", () => {
  test("removes the token and renumbers the higher ones", () => {
    expect(dropToken("x [Image #1] y [Image #2]", 1)).toBe("x  y [Image #1]");
  });
  test("leaves the lower tokens alone", () => {
    expect(dropToken("[Image #1] [Image #2] [Image #3]", 2)).toBe("[Image #1]  [Image #2]");
  });
  test("removes every copy of the token", () => {
    expect(dropToken("[Image #1][Image #1]", 1)).toBe("");
  });
});

describe("sizeReason", () => {
  test("names the limit for a larger image only", () => {
    expect(sizeReason(MAX_IMAGE_BYTES)).toBeUndefined();
    expect(sizeReason(MAX_IMAGE_BYTES + 1)).toContain("20 MB");
  });
});

describe("sendable", () => {
  test("carries the position and name of each chip that uploaded", () => {
    const chips: Chip[] = [
      { id: "a", status: "refused", reason: "no" },
      { id: "b", status: "done", name: "b.png" },
      { id: "c", status: "uploading" },
      { id: "d", status: "done", name: "d.png" },
    ];
    expect(sendable(chips)).toEqual([
      { n: 2, name: "b.png" },
      { n: 4, name: "d.png" },
    ]);
  });
});
