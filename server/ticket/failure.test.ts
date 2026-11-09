import { expect, test } from "bun:test";
import { formatFailure } from "./failure";

test("a failure prints as one line with ticket, check and field", () => {
  expect(
    formatFailure({ ticket: "01-a.md", check: "no-paths", field: "touches", detail: "d" }),
  ).toBe("01-a.md: no-paths: touches: d");
});
