import { describe, expect, test } from "bun:test";
import { emptyMap, type MapState } from "../fold";
import { added } from "./added";
import { moved } from "./moved";
import { rootAdded } from "./root-added";

/** The tree worked example: X real under what, G ghost under X, Y real under X. */
function example(): MapState {
  const map = emptyMap();
  rootAdded.apply(map, { type: "root_added", id: "what", title: "W", why: "w" });
  for (const [id, parent] of [
    ["x", "what"],
    ["g", "x"],
    ["y", "x"],
  ] as const) {
    added.apply(map, { type: "added", id, kind: "card", title: id, why: "", parent });
  }
  for (const id of ["x", "y"]) (map.nodes.get(id) as { ghost: boolean }).ghost = false;
  return map;
}

describe("moved", () => {
  test("a real card under a ghost is refused, and under a real card passes", () => {
    const map = example();
    expect(moved.check(map, { type: "moved", id: "y", parent: "g" })).toContain(
      "real card under a ghost",
    );
    (map.nodes.get("g") as { ghost: boolean }).ghost = false;
    expect(moved.check(map, { type: "moved", id: "y", parent: "g" })).toBeUndefined();
    moved.apply(map, { type: "moved", id: "y", parent: "g" });
    expect(map.nodes.get("y")?.parent).toBe("g");
  });

  test("a card under its own descendant is refused as a loop", () => {
    expect(moved.check(example(), { type: "moved", id: "x", parent: "y" })).toContain("loop");
  });

  test("bad input is refused", () => {
    const map = example();
    added.apply(map, { type: "added", id: "o", kind: "option", title: "o", why: "" });
    expect(moved.check(map, { type: "moved", id: 1, parent: "x" })).toContain("needs a card");
    expect(moved.check(map, { type: "moved", id: "nope", parent: "x" })).toContain("unknown node");
    expect(moved.check(map, { type: "moved", id: "o", parent: "x" })).toContain("not a card");
    expect(moved.check(map, { type: "moved", id: "what", parent: "x" })).toContain("top card");
  });
});
