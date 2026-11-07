import { describe, expect, test } from "bun:test";
import { type Event, emptyMap, type MapState } from "../fold";
import { added } from "./added";
import { linked } from "./linked";
import { rootAdded } from "./root-added";

function base(): MapState {
  const map = emptyMap();
  rootAdded.apply(map, { type: "root_added", id: "what", title: "W", why: "w" });
  for (const id of ["a", "b"]) {
    added.apply(map, { type: "added", id, kind: "card", title: id, why: "", parent: "what" });
  }
  return map;
}

const link = (extra: Record<string, unknown>): Event => ({
  type: "linked",
  from: "a",
  to: "b",
  link: "depends_on",
  why: "takes b",
  ...extra,
});

describe("linked", () => {
  test("a depends_on link folds with its reason, and a relink on a ghost replaces it", () => {
    const map = base();
    linked.apply(map, link({}));
    linked.apply(map, link({ why: "new" }));
    expect(map.links).toEqual([
      { from: "a", to: "b", type: "depends_on", why: "new", at: expect.any(Number) },
    ]);
  });

  test("a link without a reason keeps an empty reason", () => {
    const map = base();
    linked.apply(map, link({ link: "supported_by", why: undefined }));
    expect(map.links[0]?.why).toBe("");
  });

  test("a refines link sets the parent and keeps no link", () => {
    const map = base();
    expect(linked.check(map, link({ link: "refines", why: undefined }))).toBeUndefined();
    linked.apply(map, link({ link: "refines", why: undefined }));
    expect(map.nodes.get("a")?.parent).toBe("b");
    expect(map.links).toEqual([]);
  });

  test("bad input is refused", () => {
    const map = base();
    expect(linked.check(map, link({ from: 1 }))).toContain("two nodes");
    expect(linked.check(map, link({ link: "relates" }))).toContain("link type");
    expect(linked.check(map, link({ why: 1 }))).toContain("text");
    expect(linked.check(map, link({ why: "" }))).toContain("needs a reason");
  });
});
