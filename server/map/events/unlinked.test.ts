import { describe, expect, test } from "bun:test";
import { emptyMap } from "../fold";
import { unlinked } from "./unlinked";

describe("unlinked", () => {
  const event = { type: "unlinked", from: "a", to: "b", link: "depends_on" };
  const map = () => {
    const m = emptyMap();
    m.links.push({ from: "a", to: "b", type: "depends_on", why: "w" });
    m.links.push({ from: "a", to: "b", type: "supported_by", why: "" });
    return m;
  };

  test("takes out the one link of that type", () => {
    const m = map();
    expect(unlinked.check(m, event)).toBeUndefined();
    unlinked.apply(m, event);
    expect(m.links.map((l) => l.type)).toEqual(["supported_by"]);
  });

  test("refuses a missing link, a bad type, a refines link and bad input", () => {
    const m = map();
    expect(unlinked.check(m, { ...event, to: "c" })).toContain("no depends_on link");
    expect(unlinked.check(m, { ...event, link: "x" })).toContain("link type");
    expect(unlinked.check(m, { ...event, link: "refines" })).toContain("move");
    expect(unlinked.check(m, { ...event, from: 1 })).toContain("two nodes");
  });
});
