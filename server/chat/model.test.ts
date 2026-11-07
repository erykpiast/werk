import { describe, expect, test } from "bun:test";
import {
  callTokens,
  defaultWindow,
  fraction,
  isEffort,
  OPUS,
  pairOf,
  pieColor,
  SONNET,
  startEffort,
} from "./model";

describe("the models", () => {
  test("only the two pinned choices pass as a pair", () => {
    expect(pairOf(SONNET, OPUS)).toEqual({ model: SONNET, advisor: OPUS });
    expect(pairOf(SONNET, undefined)).toEqual({ model: SONNET, advisor: OPUS });
    expect(pairOf(OPUS, "")).toEqual({ model: OPUS, advisor: "" });
    expect(pairOf(OPUS, undefined)).toEqual({ model: OPUS, advisor: "" });
    expect(pairOf(OPUS, OPUS)).toEqual({ model: OPUS, advisor: "" });
    expect(pairOf(SONNET, "")).toBeUndefined();
    expect(pairOf(OPUS, SONNET)).toBeUndefined();
    expect(pairOf("sonnet", OPUS)).toBeUndefined();
    expect(pairOf(undefined, OPUS)).toBeUndefined();
  });

  test("each model starts at its own effort, and the efforts are the five levels", () => {
    expect(startEffort(SONNET)).toBe("high");
    expect(startEffort(OPUS)).toBe("medium");
    for (const id of ["low", "medium", "high", "xhigh", "max"]) expect(isEffort(id)).toBe(true);
    expect(isEffort("extreme")).toBe(false);
  });

  test("a million-token model counts a million before a turn reports its window", () => {
    expect(defaultWindow(SONNET)).toBe(1_000_000);
    expect(defaultWindow(OPUS)).toBe(200_000);
  });

  test("the pie is blue under a third, yellow from a third, red from two thirds", () => {
    expect(pieColor(0)).toBe("blue");
    expect(pieColor(0.33)).toBe("blue");
    expect(pieColor(1 / 3)).toBe("yellow");
    expect(pieColor(0.66)).toBe("yellow");
    expect(pieColor(2 / 3)).toBe("red");
    expect(pieColor(1)).toBe("red");
  });

  test("the fill is the use over the window, kept between 0 and 1", () => {
    expect(fraction({ used: 70_000, window: 200_000 })).toBe(0.35);
    expect(fraction({ used: 5, window: 0 })).toBe(0);
    expect(fraction({ used: 300, window: 200 })).toBe(1);
    expect(fraction({ used: -3, window: 200 })).toBe(0);
  });

  test("a call's tokens are the sum of its four counts, and a missing one is zero", () => {
    expect(
      callTokens({
        input_tokens: 1,
        output_tokens: 2,
        cache_read_input_tokens: 4,
        cache_creation_input_tokens: 8,
        other: 100,
      }),
    ).toBe(15);
    expect(callTokens({ input_tokens: "x", output_tokens: -4 })).toBe(0);
  });
});
