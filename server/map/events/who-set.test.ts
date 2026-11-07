import { describe, expect, test } from "bun:test";
import { emptyMap } from "../fold";
import { added } from "./added";
import { rootAdded } from "./root-added";
import { whoSet } from "./who-set";

describe("who_set", () => {
  test("sets who on an open card and refuses bad input and a decided card", () => {
    const map = emptyMap();
    rootAdded.apply(map, { type: "root_added", id: "what", title: "W", why: "w" });
    added.apply(map, { type: "added", id: "x", kind: "card", title: "X", why: "", parent: "what" });
    const ev = (id: unknown, who: unknown) => ({ type: "who_set", id, who });
    expect(whoSet.check(map, ev("", "you"))).toContain("card id");
    expect(whoSet.check(map, ev("zz", "you"))).toContain("unknown");
    expect(whoSet.check(map, ev("x", "nobody"))).toContain("one of");
    expect(whoSet.check(map, ev("what", "you"))).toContain("frozen");
    added.apply(map, { type: "added", id: "o", kind: "option", title: "O", why: "" });
    expect(whoSet.check(map, ev("o", "you"))).toContain("not a card");
    expect(whoSet.check(map, ev("x", "you"))).toBeUndefined();
    whoSet.apply(map, ev("x", "you"));
    expect(map.nodes.get("x")?.who).toBe("you");
  });
});
