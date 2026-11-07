import { describe, expect, test } from "bun:test";
import { emptyMap } from "../fold";
import { accepted } from "./accepted";
import { added } from "./added";
import { rootAdded } from "./root-added";

const base = () => {
  const map = emptyMap();
  rootAdded.apply(map, { type: "root_added", id: "what", title: "W", why: "w" });
  added.apply(map, { type: "added", id: "p", kind: "card", title: "P", why: "w", parent: "what" });
  added.apply(map, { type: "added", id: "k", kind: "card", title: "K", why: "w", parent: "p" });
  return map;
};

describe("accepted", () => {
  test("checks the id, ghostness and ghost parent; apply makes the node real", () => {
    const map = base();
    expect(accepted.check(map, { type: "accepted", id: "" })).toContain("id");
    expect(accepted.check(map, { type: "accepted", id: "zz" })).toContain("unknown");
    expect(accepted.check(map, { type: "accepted", id: "what" })).toContain("not a proposed");
    expect(accepted.check(map, { type: "accepted", id: "k" })).toContain("parent becomes real");
    accepted.apply(map, { type: "accepted", id: "p" });
    expect(map.nodes.get("p")?.ghost).toBe(false);
    expect(accepted.check(map, { type: "accepted", id: "k" })).toBeUndefined();
  });
});
