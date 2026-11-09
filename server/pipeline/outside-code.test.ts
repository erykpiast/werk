import { expect, test } from "bun:test";
import { endedOutsideCode } from "./outside-code";

test("a build at the free-pass ceiling ended outside its code", () => {
  expect(endedOutsideCode("capped", "free-pass ceiling: 6 red passes in a row")).toBe(true);
});
test("a build that died at the free-pass ceiling ended outside its code", () => {
  expect(
    endedOutsideCode("capped", "the build process died; free-pass ceiling: 6 red passes in a row"),
  ).toBe(true);
});
test("a build at the retry cap or the money ceiling did not", () => {
  expect(endedOutsideCode("capped", "the checks are still red; the retry cap (5) is reached")).toBe(
    false,
  );
  expect(endedOutsideCode("capped", "money ceiling: over")).toBe(false);
});
test("a build broken by git under load ended outside its code, one broken on its own did not", () => {
  expect(
    endedOutsideCode("broken", "git failed: fork failed: resource temporarily unavailable"),
  ).toBe(true);
  expect(endedOutsideCode("broken", "the ticket names no make check")).toBe(false);
});
test("a green, archived or running build did not", () => {
  expect(endedOutsideCode("green", "ok")).toBe(false);
  expect(endedOutsideCode(undefined, undefined)).toBe(false);
});
