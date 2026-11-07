import { describe, expect, test } from "bun:test";
import { type Event, emptyMap, type MapState } from "../fold";
import { rootAdded } from "./root-added";

function base(): MapState {
  const map = emptyMap();
  rootAdded.apply(map, { type: "root_added", id: "what", title: "W", why: "w" });
  return map;
}

describe("rootAdded", () => {
  test("creates a decided top card", () => {
    const map = base();
    expect(map.nodes.get("what")).toMatchObject({ status: "decided", ghost: false });
    expect(
      rootAdded.check(map, { type: "root_added", id: "how", title: "H", why: "w" }),
    ).toBeUndefined();
  });

  const refused: [Event, string][] = [
    [{ type: "root_added", id: "other", title: "T", why: "w" }, "top card"],
    [{ type: "root_added", id: "what", title: "T", why: "w" }, "exists"],
    [{ type: "root_added", id: "how", title: "", why: "w" }, "title"],
    [{ type: "root_added", id: "how", title: "T" }, "why"],
  ];
  for (const [event, rule] of refused) {
    test(`refuses ${rule}`, () => {
      expect(rootAdded.check(base(), event)).toContain(rule);
    });
  }
});
