import { describe, expect, test } from "bun:test";
import { emptyMap, type MapState } from "../fold";
import { added } from "./added";
import { killed } from "./killed";
import { rootAdded } from "./root-added";
import { statusSet } from "./status-set";
import { whoSet } from "./who-set";

function base(): MapState {
  const map = emptyMap();
  rootAdded.apply(map, { type: "root_added", id: "what", title: "W", why: "w" });
  added.apply(map, { type: "added", id: "x", kind: "card", title: "X", why: "", parent: "what" });
  return map;
}

const set = (id: unknown, status: unknown) => ({ type: "status_set", id, status });

describe("status_set", () => {
  test("bad input is refused", () => {
    const map = base();
    expect(statusSet.check(map, set("", "open"))).toContain("card id");
    expect(statusSet.check(map, set("zz", "open"))).toContain("unknown");
    expect(statusSet.check(map, set("x", "done"))).toContain("one of");
    expect(statusSet.check(map, set("what", "open"))).toContain("reopen");
    added.apply(map, { type: "added", id: "o", kind: "option", title: "O", why: "" });
    expect(statusSet.check(map, set("o", "open"))).toContain("not a card");
  });

  test("open and proto move freely and a decided move runs the check", () => {
    const map = base();
    expect(statusSet.check(map, set("x", "proto"))).toBeUndefined();
    statusSet.apply(map, set("x", "proto"));
    expect(map.nodes.get("x")?.status).toBe("proto");
    expect(statusSet.check(map, set("x", "decided"))).toContain("3 missing");
    whoSet.apply(map, { type: "who_set", id: "x", who: "me" });
    killed.apply(map, { type: "killed", id: "x", form: "revisit" });
    expect(statusSet.check(map, set("x", "decided"))).toBeUndefined();
    statusSet.apply(map, set("x", "decided"));
    expect(statusSet.check(map, set("x", "open"))).toContain("decided");
  });
});
