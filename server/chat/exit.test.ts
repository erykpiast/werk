import { expect, test } from "bun:test";
import { exitError, retryCannotFix } from "./exit";

test("a login problem, a missing credential and a bad flag cannot be fixed by a retry", () => {
  for (const error of [
    "Not logged in. Please run /login",
    "Invalid API key",
    "missing credential",
    "error: unknown option '--bogus'",
    "werk: the program claude is not on the program search list (3 folders).",
  ]) {
    expect(retryCannotFix(error)).toBe(true);
  }
});

test("an unknown error may be fixed by a retry", () => {
  expect(retryCannotFix("boom: something odd")).toBe(false);
  expect(retryCannotFix("the agent exited with code 1")).toBe(false);
});

test("the whole error output wins over the last error result, and the code is the last resort", () => {
  expect(exitError({ code: 1, stderr: " first\nsecond \n", lastError: "x" })).toBe("first\nsecond");
  expect(exitError({ code: 1, stderr: "", lastError: "x" })).toBe("x");
  expect(exitError({ code: 2, stderr: "", lastError: undefined })).toBe(
    "the agent exited with code 2",
  );
  expect(exitError({ code: null, stderr: "", lastError: undefined })).toBe(
    "the agent exited with code unknown",
  );
});
