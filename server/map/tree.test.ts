import { describe, expect, test } from "bun:test";
import { emptyMap, type MapState } from "./fold";
import { ancestors, checkParent, inLineage, setParent } from "./tree";

/** what > x > (g ghost, y); z under what. */
function tree(): MapState {
  const map = emptyMap();
  const put = (id: string, parent: string | undefined, ghost: boolean, kind = "card") =>
    map.nodes.set(id, {
      id,
      kind: kind as "card",
      title: id,
      why: "",
      body: "",
      status: "open",
      ghost,
      ...(parent === undefined ? {} : { parent }),
    });
  put("what", undefined, false);
  put("x", "what", false);
  put("g", "x", true);
  put("y", "x", false);
  put("z", "what", false);
  put("o", undefined, false, "option");
  return map;
}

describe("tree rules", () => {
  test("ancestors run nearest first and inLineage works both ways", () => {
    const map = tree();
    expect(ancestors(map, "y")).toEqual(["x", "what"]);
    expect(inLineage(map, "y", "what")).toBe(true);
    expect(inLineage(map, "what", "y")).toBe(true);
    expect(inLineage(map, "y", "z")).toBe(false);
  });

  test("a loop already in the log ends the walk", () => {
    const map = tree();
    (map.nodes.get("what") as { parent?: string }).parent = "y";
    expect(ancestors(map, "y")).toEqual(["x", "what"]);
  });

  test("a real card under a ghost is refused with its case", () => {
    expect(checkParent(tree(), "y", "g")).toContain("real card under a ghost");
  });

  test("a card under its own descendant is refused as a loop", () => {
    expect(checkParent(tree(), "x", "y")).toContain("loop");
    expect(checkParent(tree(), "x", "x")).toContain("loop");
  });

  test("a ghost under a ghost, a real card under a real card and a new node pass", () => {
    const map = tree();
    expect(checkParent(map, "g", "z")).toBeUndefined();
    expect(checkParent(map, "y", "z")).toBeUndefined();
    expect(checkParent(map, "new", "g")).toBeUndefined();
  });

  test("an unknown parent and a parent that is no card are refused", () => {
    expect(checkParent(tree(), "y", "nope")).toContain("unknown node nope");
    expect(checkParent(tree(), "y", "o")).toContain("not a card");
  });

  test("a move that makes a depends_on link a lineage link removes the link", () => {
    const map = tree();
    map.links.push({ from: "z", to: "y", type: "depends_on", why: "w" });
    map.links.push({ from: "z", to: "x", type: "supported_by", why: "" });
    setParent(map, "z", "y");
    expect(map.nodes.get("z")?.parent).toBe("y");
    expect(map.links.map((l) => l.type)).toEqual(["supported_by"]);
  });
});
