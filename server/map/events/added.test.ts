import { describe, expect, test } from "bun:test";
import { type Event, emptyMap, type MapState } from "../fold";
import { added } from "./added";
import { rootAdded } from "./root-added";

function base(): MapState {
  const map = emptyMap();
  rootAdded.apply(map, { type: "root_added", id: "what", title: "W", why: "w" });
  return map;
}

const card = (extra: Record<string, unknown> = {}): Event => ({
  type: "added",
  id: "x",
  kind: "card",
  title: "X",
  why: "w",
  parent: "what",
  ...extra,
});

describe("added", () => {
  test("a card under a real card folds as a ghost with the status open", () => {
    const map = base();
    expect(added.check(map, card())).toBeUndefined();
    added.apply(map, card());
    expect(map.nodes.get("x")).toMatchObject({
      ghost: true,
      status: "open",
      parent: "what",
      body: "",
    });
  });

  test("a proposed status and a body are kept", () => {
    const map = base();
    added.apply(map, card({ status: "proto", body: "b" }));
    expect(map.nodes.get("x")).toMatchObject({ status: "proto", body: "b" });
  });

  test("a ghost may sit under a ghost", () => {
    const map = base();
    added.apply(map, card());
    expect(added.check(map, card({ id: "y", parent: "x" }))).toBeUndefined();
  });

  const refused: [string, Event, string][] = [
    ["no id", card({ id: "" }), "id"],
    ["a taken id", card({ id: "what" }), "exists"],
    ["a bad kind", card({ kind: "thing" }), "kind"],
    ["no title", card({ title: "" }), "title"],
    ["no why", card({ why: 1 }), "why"],
    ["a bad body", card({ body: 1 }), "body"],
    ["a bad status", card({ status: "decided" }), "status"],
    ["a card with no parent", card({ parent: undefined }), "under a parent"],
    ["an unknown parent", card({ parent: "zzz" }), "unknown node zzz"],
    ["a parent that is no card", card({ parent: "o" }), "not a card"],
    ["an option with a parent", card({ kind: "option" }), "an option takes no parent"],
    ["a source with a parent", card({ kind: "source" }), "a source takes no parent"],
  ];
  for (const [name, event, rule] of refused) {
    test(`refuses ${name}`, () => {
      const map = base();
      added.apply(map, { type: "added", id: "o", kind: "option", title: "O", why: "w" });
      expect(added.check(map, event)).toContain(rule);
    });
  }

  test("who, waivers, why-not, url and finding fold onto the node", () => {
    const map = base();
    added.apply(map, card({ who: "you", no_basis: "r", unchallenged: "u", obligation: "ob" }));
    expect(map.nodes.get("x")).toMatchObject({ who: "you", noBasis: "r", unchallenged: "u" });
    const option: Event = {
      type: "added",
      id: "o",
      kind: "option",
      title: "O",
      why: "",
      why_not: "n",
    };
    const source: Event = {
      type: "added",
      id: "s",
      kind: "source",
      title: "S",
      why: "",
      url: "u",
      finding: "f",
    };
    added.apply(map, option);
    added.apply(map, source);
    expect(map.nodes.get("o")?.whyNot).toBe("n");
    expect(map.nodes.get("s")).toMatchObject({ url: "u", finding: "f" });
  });

  test("refuses a bad who, an empty waiver and a field of the wrong kind", () => {
    const map = base();
    expect(added.check(map, card({ who: "them" }))).toContain("who decides");
    expect(added.check(map, card({ no_basis: " " }))).toContain("no_basis");
    expect(added.check(map, card({ why_not: "n" }))).toContain("belongs to a option");
  });

  test("an option takes no parent and folds", () => {
    const map = base();
    const option: Event = { type: "added", id: "o", kind: "option", title: "O", why: "w" };
    expect(added.check(map, option)).toBeUndefined();
    added.apply(map, option);
    expect(map.nodes.get("o")?.parent).toBeUndefined();
  });
});
