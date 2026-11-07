import { describe, expect, test } from "bun:test";
import { emptyMap } from "./fold";
import { heldLinks, isHeld } from "./held";

describe("held links", () => {
  test("a link is held while either end is a ghost and live when both are real", () => {
    const map = emptyMap();
    const node = (id: string, ghost: boolean) =>
      map.nodes.set(id, { id, kind: "card", title: id, why: "", body: "", status: "open", ghost });
    node("a", true);
    node("b", false);
    node("c", false);
    map.links.push({ from: "a", to: "b", type: "depends_on", why: "w" });
    map.links.push({ from: "c", to: "b", type: "depends_on", why: "w" });
    expect(heldLinks(map).map((l) => l.from)).toEqual(["a"]);
    expect(isHeld(map, "b", "a")).toBe(true);
    (map.nodes.get("a") as { ghost: boolean }).ghost = false;
    expect(heldLinks(map)).toEqual([]);
    expect(isHeld(map, "a", "gone")).toBe(true);
  });
});
