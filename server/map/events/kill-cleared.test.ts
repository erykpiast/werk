import { describe, expect, test } from "bun:test";
import { emptyMap } from "../fold";
import { added } from "./added";
import { killCleared } from "./kill-cleared";
import { killed } from "./killed";
import { rootAdded } from "./root-added";

describe("kill_cleared", () => {
  test("clears an open card and refuses a decided one", () => {
    const map = emptyMap();
    rootAdded.apply(map, { type: "root_added", id: "what", title: "W", why: "w" });
    added.apply(map, { type: "added", id: "x", kind: "card", title: "X", why: "", parent: "what" });
    killed.apply(map, { type: "killed", id: "x", form: "revisit" });
    const ev = (id: unknown) => ({ type: "kill_cleared", id });
    expect(killCleared.check(map, ev(""))).toContain("card id");
    expect(killCleared.check(map, ev("zz"))).toContain("unknown");
    expect(killCleared.check(map, ev("what"))).toContain("fact it had");
    expect(killCleared.check(map, ev("x"))).toBeUndefined();
    killCleared.apply(map, ev("x"));
    killCleared.apply(map, ev("zz"));
    expect(map.nodes.get("x")?.kill).toEqual([]);
  });
});
