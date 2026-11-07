import { describe, expect, test } from "bun:test";
import { emptyMap } from "../fold";
import { added } from "./added";
import { killStateSet } from "./kill-state-set";
import { killed } from "./killed";
import { rootAdded } from "./root-added";

describe("kill_state_set", () => {
  test("records a state by number with a detail, and refuses bad input", () => {
    const map = emptyMap();
    rootAdded.apply(map, { type: "root_added", id: "what", title: "W", why: "w" });
    added.apply(map, { type: "added", id: "x", kind: "card", title: "X", why: "", parent: "what" });
    killed.apply(map, { type: "killed", id: "x", form: "revisit" });
    const ev = (extra: Record<string, unknown>) => ({
      type: "kill_state_set",
      id: "x",
      n: 1,
      state: "fired",
      ...extra,
    });
    expect(killStateSet.check(map, ev({ id: "" }))).toContain("card id");
    expect(killStateSet.check(map, ev({ id: "zz" }))).toContain("unknown");
    expect(killStateSet.check(map, ev({ n: 0 }))).toContain("whole number");
    expect(killStateSet.check(map, ev({ n: 2 }))).toContain("no criterion 2");
    expect(killStateSet.check(map, ev({ state: "dead" }))).toContain("one of");
    expect(killStateSet.check(map, ev({ detail: 1 }))).toContain("text");
    killStateSet.apply(map, ev({ detail: "seen" }));
    expect(map.nodes.get("x")?.kill?.[0]).toMatchObject({ state: "fired", detail: "seen" });
    killStateSet.apply(map, ev({ state: "monitored" }));
    killStateSet.apply(map, ev({ n: 9 }));
    expect(map.nodes.get("x")?.kill?.[0]).toEqual({
      form: "revisit",
      words: {},
      state: "monitored",
    });
  });
});
