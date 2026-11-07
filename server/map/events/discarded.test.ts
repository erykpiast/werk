import { describe, expect, test } from "bun:test";
import { emptyMap } from "../fold";
import { added } from "./added";
import { discarded } from "./discarded";
import { rootAdded } from "./root-added";

const base = () => {
  const map = emptyMap();
  rootAdded.apply(map, { type: "root_added", id: "what", title: "W", why: "w" });
  added.apply(map, { type: "added", id: "p", kind: "card", title: "P", why: "w", parent: "what" });
  added.apply(map, { type: "added", id: "k", kind: "card", title: "K", why: "w", parent: "p" });
  return map;
};

describe("discarded", () => {
  test("refuses a real node and a parent with children; apply remembers the id", () => {
    const map = base();
    expect(discarded.check(map, { type: "discarded", id: "" })).toContain("id");
    expect(discarded.check(map, { type: "discarded", id: "zz" })).toContain("unknown");
    expect(discarded.check(map, { type: "discarded", id: "what" })).toContain("real");
    expect(discarded.check(map, { type: "discarded", id: "p" })).toContain("child leaves");
    discarded.apply(map, { type: "discarded", id: "k" });
    expect(map.nodes.has("k")).toBe(false);
    added.apply(
      map,
      { type: "added", id: "k", kind: "card", title: "K", why: "w", parent: "p" },
      9,
    );
    expect(map.markers).toEqual([{ seq: 9, id: "k" }]);
  });
});
