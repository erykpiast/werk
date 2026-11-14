import { describe, expect, test } from "bun:test";
import { parseAnswers, parseDropped } from "./writer-lists";

const answer = { id: "a", title: "T", why: "W", body: "B" };

describe("parseAnswers", () => {
  test("an empty array is no entries and no error", () => {
    expect(parseAnswers("[]")).toEqual({ entries: [] });
  });
  test("a missing file, bad JSON and a non-array give distinct errors", () => {
    const errors = [parseAnswers(undefined), parseAnswers("{"), parseAnswers("{}")].map(
      (r) => r.error,
    );
    expect(new Set(errors).size).toBe(3);
    expect(errors[0]).toContain("missing");
    expect(errors[1]).toContain("not valid JSON");
    expect(errors[2]).toContain("not an array");
  });
  test("an entry with no why names its position", () => {
    const { why: _, ...rest } = answer;
    expect(parseAnswers(JSON.stringify([answer, rest])).error).toBe("Answer entry 2 has no why.");
  });
  test("an empty or non-text field and a non-object entry are errors", () => {
    expect(parseAnswers(JSON.stringify([{ ...answer, body: " " }])).error).toContain(
      "entry 1 has a body",
    );
    expect(parseAnswers(JSON.stringify([{ ...answer, id: 3 }])).error).toContain("has a id");
    expect(parseAnswers("[1]").error).toContain("not an object");
    expect(parseAnswers("[[]]").error).toContain("not an object");
  });
  test("a valid list keeps the file order", () => {
    const second = { ...answer, id: "b" };
    expect(parseAnswers(JSON.stringify([second, answer])).entries).toEqual([second, answer]);
  });
});

describe("parseDropped", () => {
  test("an empty array is no entries and no error", () => {
    expect(parseDropped("[]")).toEqual({ entries: [] });
  });
  test("a missing file, bad JSON and a non-array give distinct errors", () => {
    const errors = [parseDropped(undefined), parseDropped("x"), parseDropped("1")].map(
      (r) => r.error,
    );
    expect(new Set(errors).size).toBe(3);
  });
  test("a valid list keeps the file order", () => {
    const list = [
      { ticket: 4, reason: "Gone." },
      { ticket: 2, reason: "Done." },
    ];
    expect(parseDropped(JSON.stringify(list)).entries).toEqual(list);
  });
  test("a ticket that is not a whole number names its position", () => {
    expect(parseDropped(JSON.stringify([{ ticket: 1.5, reason: "r" }])).error).toBe(
      "Dropped entry 1 has a ticket that is not a whole number.",
    );
    expect(parseDropped(JSON.stringify([{ ticket: "1", reason: "r" }])).error).toContain(
      "whole number",
    );
    expect(parseDropped(JSON.stringify([{ reason: "r" }])).error).toBe(
      "Dropped entry 1 has no ticket.",
    );
  });
  test("an empty or missing reason names its position", () => {
    expect(parseDropped(JSON.stringify([{ ticket: 1, reason: "" }])).error).toBe(
      "Dropped entry 1 has a reason that is not non-empty text.",
    );
    expect(parseDropped(JSON.stringify([{ ticket: 1 }])).error).toBe(
      "Dropped entry 1 has no reason.",
    );
    expect(parseDropped("[null]").error).toContain("not an object");
  });
});
