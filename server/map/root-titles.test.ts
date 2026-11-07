import { describe, expect, test } from "bun:test";
import { rootTitles } from "./root-titles";

describe("rootTitles", () => {
  test("titles the requirements card and the build-rules card after the folder", () => {
    expect(rootTitles("shop")).toEqual({ what: "What shop does", how: "How shop is built" });
  });

  test("keeps spaces, dots and capitals as written", () => {
    expect(rootTitles("My App.v2")).toEqual({
      what: "What My App.v2 does",
      how: "How My App.v2 is built",
    });
  });
});
