import { describe, expect, test } from "bun:test";
import { choiceOf, INITIAL_SETTINGS, parseSettings, pieOf, requestOf } from "./context-pie";

describe("the context pie", () => {
  test("70,000 tokens of 200,000 is a yellow pie at 35%", () => {
    expect(pieOf({ used: 70_000, window: 200_000 })).toMatchObject({
      percent: 35,
      color: "yellow",
    });
  });

  test("the colours change at a third and at two thirds", () => {
    expect(pieOf({ used: 10, window: 100 }).color).toBe("blue");
    expect(pieOf({ used: 40, window: 100 }).color).toBe("yellow");
    expect(pieOf({ used: 70, window: 100 }).color).toBe("red");
  });

  test("the drawing fills the share of the circle", () => {
    expect(pieOf({ used: 50, window: 100 }).background).toContain("180deg");
  });
});

describe("the settings of the pane", () => {
  test("whole settings parse, and a broken set does not", () => {
    expect(parseSettings(INITIAL_SETTINGS)).toEqual(INITIAL_SETTINGS);
    expect(parseSettings({ ...INITIAL_SETTINGS, effort: "mega" })).toBeUndefined();
    expect(parseSettings({ ...INITIAL_SETTINGS, model: "other" })).toBeUndefined();
    expect(parseSettings({ ...INITIAL_SETTINGS, window: 0 })).toBeUndefined();
    expect(parseSettings(null)).toBeUndefined();
    expect(parseSettings("x")).toBeUndefined();
  });

  test("a choice maps to its model and back", () => {
    const opus = requestOf("opus");
    expect(opus).toEqual({ model: "claude-opus-5-5", advisor: "" });
    expect(choiceOf({ model: "claude-opus-5-5" })).toBe("opus");
    expect(choiceOf(INITIAL_SETTINGS)).toBe("sonnet-advisor");
    expect(requestOf("none")).toBeUndefined();
  });
});
