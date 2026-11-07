import { describe, expect, test } from "bun:test";
import { emptyMap } from "../fold";
import { added } from "./added";
import { rootAdded } from "./root-added";
import { waived } from "./waived";

describe("waived", () => {
  test("a waiver needs a reason and a waivable fact, and sets the field of the fact", () => {
    const map = emptyMap();
    rootAdded.apply(map, { type: "root_added", id: "what", title: "W", why: "w" });
    added.apply(map, { type: "added", id: "x", kind: "card", title: "X", why: "", parent: "what" });
    const ev = (id: unknown, fact: unknown, reason: unknown) => ({
      type: "waived",
      id,
      fact,
      reason,
    });
    expect(waived.check(map, ev("", "basis", "r"))).toContain("card id");
    expect(waived.check(map, ev("zz", "basis", "r"))).toContain("unknown");
    expect(waived.check(map, ev("x", "who", "r"))).toContain("cannot be waived");
    expect(waived.check(map, ev("x", "basis", " "))).toContain("reason");
    expect(waived.check(map, ev("what", "basis", "r"))).toContain("frozen");
    added.apply(map, { type: "added", id: "o", kind: "option", title: "O", why: "" });
    expect(waived.check(map, ev("o", "basis", "r"))).toContain("not a card");
    waived.apply(map, ev("x", "basis", "root"));
    waived.apply(map, ev("x", "option", "none weighed"));
    waived.apply(map, ev("zz", "option", "none"));
    expect(map.nodes.get("x")?.noBasis).toBe("root");
    expect(map.nodes.get("x")?.unchallenged).toBe("none weighed");
  });
});
