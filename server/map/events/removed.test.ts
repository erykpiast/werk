import { describe, expect, test } from "bun:test";
import { emptyMap } from "../fold";
import { accepted } from "./accepted";
import { added } from "./added";
import { removed } from "./removed";
import { restored } from "./restored";
import { rootAdded } from "./root-added";

const base = () => {
  const map = emptyMap();
  rootAdded.apply(map, { type: "root_added", id: "what", title: "W", why: "w" });
  added.apply(map, { type: "added", id: "p", kind: "card", title: "P", why: "w", parent: "what" });
  accepted.apply(map, { type: "accepted", id: "p" });
  return map;
};

describe("removed and restored", () => {
  test("a removal takes a real card out and a restore brings it back", () => {
    const map = base();
    expect(removed.check(map, { type: "removed", id: "" })).toContain("id");
    expect(removed.check(map, { type: "removed", id: "what" })).toContain("top card");
    removed.apply(map, { type: "removed", id: "p" });
    expect(map.nodes.has("p")).toBe(false);
    expect(restored.check(map, { type: "restored", id: "" })).toContain("id");
    expect(restored.check(map, { type: "restored", id: "p" })).toBeUndefined();
    restored.apply(map, { type: "restored", id: "p" });
    expect(map.nodes.has("p")).toBe(true);
  });
});
