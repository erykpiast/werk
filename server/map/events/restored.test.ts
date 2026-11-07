import { describe, expect, test } from "bun:test";
import { emptyMap } from "../fold";
import { accepted } from "./accepted";
import { added } from "./added";
import { removed } from "./removed";
import { restored } from "./restored";
import { rootAdded } from "./root-added";

describe("restored", () => {
  test("restores a removal, and refuses what no removal named", () => {
    const map = emptyMap();
    rootAdded.apply(map, { type: "root_added", id: "what", title: "W", why: "w" });
    added.apply(map, {
      type: "added",
      id: "p",
      kind: "card",
      title: "P",
      why: "w",
      parent: "what",
    });
    accepted.apply(map, { type: "accepted", id: "p" });
    expect(restored.check(map, { type: "restored", id: "" })).toContain("id");
    expect(restored.check(map, { type: "restored", id: "p" })).toContain("not removed");
    removed.apply(map, { type: "removed", id: "p" });
    expect(restored.check(map, { type: "restored", id: "p" })).toBeUndefined();
    restored.apply(map, { type: "restored", id: "p" });
    expect(map.nodes.has("p")).toBe(true);
    expect(restored.allowsOut).toBe(true);
  });
});
