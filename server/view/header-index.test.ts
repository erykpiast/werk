import { expect, test } from "bun:test";
import { applyAll } from "../../test/map-build";
import { emptyMap } from "../map/fold";
import { headerIndex } from "./header-index";

test("the index lists real nodes in map order with the flags and the counts, and no ghost", () => {
  const map = applyAll(emptyMap(), [
    { type: "root_added", id: "what", title: "What", why: "w" },
    { type: "added", id: "a", kind: "card", title: "A", why: "wa", parent: "what" },
    { type: "accepted", id: "a" },
    { type: "added", id: "ghost", kind: "card", title: "G", why: "wg", parent: "what" },
    { type: "added", id: "s", kind: "source", title: "S", why: "", finding: "found" },
    { type: "accepted", id: "s" },
  ]);
  const index = headerIndex(map);
  expect(index.nodes.map((n) => n.id)).toEqual(["what", "a", "s"]);
  expect(index.nodes[1]).toMatchObject({ kind: "card", parent: "what", stale: false });
  expect(index.nodes[2]).toMatchObject({ kind: "source", finding: "found", status: "" });
  expect(index.counts.what?.cards).toBe(1);
  expect(index.counts.ghost).toBeUndefined();
});
