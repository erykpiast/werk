import { describe, expect, test } from "bun:test";
import { compareToBase, notComparable, testsOf } from "./baseline-compare";

const fails = (...names: string[]) => names.map((name) => `(fail) ${name} [1.00ms]`).join("\n");

describe("compareToBase", () => {
  test("a red test that is red on the base too is masked", () => {
    expect(compareToBase(fails("a", "b"), { result: "red", output: fails("b", "a", "c") })).toEqual(
      { kind: "masked", tests: ["a", "b"] },
    );
  });
  test("a red test that is green on the base stays red", () => {
    expect(compareToBase(fails("a", "b"), { result: "red", output: fails("a") })).toEqual({
      kind: "red",
      baseRed: ["a"],
    });
  });
  test("a green base masks nothing", () => {
    expect(compareToBase(fails("a"), { result: "green", output: fails("a") })).toEqual({
      kind: "red",
      baseRed: [],
    });
  });
  test("a candidate with no red test is never masked", () => {
    expect(compareToBase("boom", { result: "red", output: fails("a") }).kind).toBe("red");
  });
});

describe("notComparable", () => {
  test("an output with no red test is not compared", () => {
    expect(notComparable("make: *** Error 1")).toContain("no red test");
  });
  test("an exhausted machine is not compared", () => {
    expect(notComparable(`${fails("a")}\nspawn EMFILE`)).toContain("exhausted");
  });
  test("a named red test is compared", () => {
    expect(notComparable(fails("a"))).toBeUndefined();
    expect(testsOf(`${fails("a")}\n${fails("a")}`)).toEqual(["a"]);
  });
});
