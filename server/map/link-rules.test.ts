import { describe, expect, test } from "bun:test";
import { emptyMap, type Link, type MapState } from "./fold";
import { checkLink, isLinkType } from "./link-rules";

/** what > x > (g ghost, y); z under what; option o; source s. */
function world(): MapState {
  const map = emptyMap();
  const put = (id: string, kind: string, parent?: string, ghost = false) =>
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
  put("what", "card");
  put("x", "card", "what");
  put("g", "card", "x", true);
  put("y", "card", "x");
  put("z", "card", "what");
  put("o", "option");
  put("s", "source");
  return map;
}

const dep = (map: MapState, from: string, to: string, why = "takes it") =>
  checkLink(map, from, to, "depends_on", why);

describe("link rules", () => {
  test("link types are the four", () => {
    expect(isLinkType("depends_on")).toBe(true);
    expect(isLinkType("relates_to")).toBe(false);
    expect(isLinkType(3)).toBe(false);
  });

  test("a depends_on link across subtrees passes", () => {
    expect(dep(world(), "y", "z")).toBeUndefined();
  });

  test("a depends_on link needs a reason", () => {
    expect(dep(world(), "y", "z", "  ")).toContain("needs a reason");
  });

  test("a depends_on link to itself, an ancestor or a descendant is refused with why", () => {
    const map = world();
    expect(dep(map, "y", "y")).toContain("itself");
    expect(dep(map, "y", "x")).toContain("the tree already records it");
    expect(dep(map, "x", "y")).toContain("descendant");
    expect(dep(map, "g", "x")).toContain("ancestor");
  });

  test("a relink replaces the reason on a ghost and is refused on a real card", () => {
    const map = world();
    const link: Link = { from: "y", to: "z", type: "depends_on", why: "old" };
    map.links.push(link, { ...link, from: "g" });
    expect(dep(map, "g", "z")).toBeUndefined();
    expect(dep(map, "y", "z")).toContain("proposal");
  });

  test("a refines link sets the parent through the tree rules", () => {
    const map = world();
    expect(checkLink(map, "z", "y", "refines", "")).toBeUndefined();
    expect(checkLink(map, "y", "g", "refines", "")).toContain("real card under a ghost");
    expect(checkLink(map, "x", "y", "refines", "")).toContain("loop");
    expect(checkLink(map, "what", "z", "refines", "")).toContain("top card");
  });

  test("an option takes exactly one alternative_to link and nothing else", () => {
    const map = world();
    expect(checkLink(map, "o", "x", "refines", "")).toContain("option");
    expect(checkLink(map, "x", "o", "depends_on", "w")).toContain("option");
    expect(checkLink(map, "o", "x", "alternative_to", "")).toBeUndefined();
    map.links.push({ from: "o", to: "x", type: "alternative_to", why: "" });
    expect(checkLink(map, "o", "z", "alternative_to", "")).toContain("already an alternative");
  });

  test("a source only takes supported_by from a card", () => {
    const map = world();
    expect(checkLink(map, "x", "s", "supported_by", "")).toBeUndefined();
    expect(checkLink(map, "s", "x", "depends_on", "w")).toContain("source");
    expect(checkLink(map, "s", "x", "refines", "")).toContain("source");
    expect(checkLink(map, "x", "z", "supported_by", "")).toContain("to a source");
    expect(checkLink(map, "x", "x", "supported_by", "")).toContain("to a source");
  });

  test("an unknown end is refused", () => {
    expect(dep(world(), "nope", "z")).toContain("unknown node nope");
    expect(dep(world(), "y", "nope")).toContain("unknown node nope");
  });
});
