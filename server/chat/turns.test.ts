import { describe, expect, test } from "bun:test";
import { makeTurnAssigner, validTurnName } from "./turns";

describe("makeTurnAssigner", () => {
  test("a part goes to the oldest open turn until it ends", () => {
    const a = makeTurnAssigner();
    a.send("t1");
    a.send("t2");
    expect(a.part()).toEqual({ turn: "t1", opened: false });
    expect(a.part()).toEqual({ turn: "t1", opened: false });
    expect(a.end()).toBe("t1");
    expect(a.part()).toEqual({ turn: "t2", opened: false });
    expect(a.open()).toEqual(["t2"]);
  });

  test("a part with no open turn opens a turn that the server names", () => {
    const a = makeTurnAssigner();
    const first = a.part();
    expect(first.opened).toBe(true);
    expect(validTurnName(first.turn)).toBe(false);
    expect(a.part()).toEqual({ turn: first.turn, opened: false });
    a.end();
    expect(a.part().turn).not.toBe(first.turn);
  });

  test("a turn name that is still open is refused and kept once", () => {
    const a = makeTurnAssigner();
    expect(a.send("t1")).toBe(true);
    expect(a.send("t1")).toBe(false);
    expect(a.open()).toEqual(["t1"]);
    a.end();
    expect(a.send("t1")).toBe(true);
  });

  test("end of nothing is undefined, and end all returns the turns in order", () => {
    const a = makeTurnAssigner();
    expect(a.end()).toBeUndefined();
    a.send("x");
    a.send("y");
    expect(a.endAll()).toEqual(["x", "y"]);
    expect(a.open()).toEqual([]);
  });
});

describe("validTurnName", () => {
  test("accepts a short plain name", () => {
    for (const name of ["t1", "turn-2", "A_b-9"]) expect(validTurnName(name)).toBe(true);
  });

  test("refuses any other name, and the names the server uses", () => {
    const refused = ["", "-a", "a b", "a/b", "a<b>", "x".repeat(41), "srv-1", 5, undefined];
    for (const name of refused) expect(validTurnName(name)).toBe(false);
  });
});
