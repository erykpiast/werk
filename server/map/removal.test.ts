import { beforeEach, describe, expect, test } from "bun:test";
import { accepted } from "./events/accepted";
import { added } from "./events/added";
import { linked } from "./events/linked";
import { removed } from "./events/removed";
import { restored } from "./events/restored";
import { rootAdded } from "./events/root-added";
import {
  applyEvent,
  checkEvent,
  type Event,
  emptyMap,
  type MapState,
  registerEventType,
} from "./fold";
import { marksOf } from "./marks";
import { outMessage, removalOf, removedNodes } from "./removal";
import { rollup } from "./rollup";

beforeEach(() => {
  for (const t of [accepted, added, linked, removed, restored, rootAdded]) registerEventType(t);
});

function build(events: Event[]): MapState {
  const map = emptyMap();
  for (const event of events) {
    const rule = applyEvent(map, event);
    if (rule !== undefined) throw new Error(`${JSON.stringify(event)}: ${rule}`);
  }
  return map;
}

const card = (id: string, parent = "what"): Event => ({
  type: "added",
  id,
  kind: "card",
  title: `T ${id}`,
  why: "w",
  parent,
});
const accept = (id: string): Event => ({ type: "accepted", id });
const real = (id: string, parent = "what"): Event[] => [card(id, parent), accept(id)];
const dep = (from: string, to: string): Event => ({
  type: "linked",
  from,
  to,
  link: "depends_on",
  why: "uses it",
});
const root: Event = { type: "root_added", id: "what", title: "W", why: "w" };
const how: Event = { type: "root_added", id: "how", title: "H", why: "w" };

/** login depends on session; session has the child session-ttl. */
const example = () =>
  build([
    root,
    how,
    ...real("login"),
    ...real("session"),
    ...real("session-ttl", "session"),
    dep("login", "session"),
  ]);

describe("remove", () => {
  test("takes the subtree out and holds the link of login", () => {
    const map = example();
    applyEvent(map, { type: "removed", id: "session" });
    expect([...map.nodes.keys()]).toEqual(["what", "how", "login"]);
    expect(map.links).toEqual([]);
    expect(map.outLinks).toHaveLength(1);
    expect(removalOf(map, "session-ttl")).toBe("session");
    expect(removedNodes(map, "session").map((n) => n.id)).toEqual(["session", "session-ttl"]);
    expect(rollup(map, "what").cards).toBe(1);
  });

  test("a restore brings back the nodes in place and the link live, marks included", () => {
    const map = example();
    const before = [...map.nodes.keys()];
    const marks = marksOf(map, "login");
    applyEvent(map, { type: "removed", id: "session" });
    expect(applyEvent(map, { type: "restored", id: "session" })).toBeUndefined();
    expect([...map.nodes.keys()]).toEqual(before);
    expect(map.links).toHaveLength(1);
    expect(map.outLinks).toEqual([]);
    expect(map.outBy.size).toBe(0);
    expect(marksOf(map, "login")).toEqual(marks);
  });

  test("a write that names a removed node is refused and names the restore", () => {
    const map = example();
    applyEvent(map, { type: "removed", id: "session" });
    expect(checkEvent(map, card("session"))).toContain("restore #session");
    expect(checkEvent(map, card("x", "session-ttl"))).toContain("restore #session");
    expect(checkEvent(map, dep("login", "session"))).toContain("restore #session");
    expect(checkEvent(map, { type: "removed", id: "session" })).toContain("restore #session");
  });

  test("with reparent the children go up and a restore puts them back", () => {
    const map = build([
      root,
      how,
      ...real("a"),
      ...real("x", "a"),
      ...real("k1", "x"),
      ...real("k2", "x"),
    ]);
    applyEvent(map, { type: "removed", id: "x", reparent: true });
    expect(map.nodes.get("k1")?.parent).toBe("a");
    expect(map.nodes.get("k2")?.parent).toBe("a");
    expect(map.nodes.has("x")).toBe(false);
    const parentAt = map.removals.get("x")?.lifted[0]?.parentAt;
    applyEvent(map, { type: "restored", id: "x" });
    expect(map.nodes.get("k1")?.parent).toBe("x");
    expect(map.nodes.get("k2")?.parent).toBe("x");
    expect(map.nodes.get("x")?.parent).toBe("a");
    expect(parentAt).toBeDefined();
  });

  test("a lifted child that moved away stays where it is", () => {
    const map = build([
      root,
      how,
      ...real("a"),
      ...real("b"),
      ...real("x", "a"),
      ...real("k", "x"),
    ]);
    applyEvent(map, { type: "removed", id: "x", reparent: true });
    const k = map.nodes.get("k");
    if (k) k.parent = "b";
    applyEvent(map, { type: "restored", id: "x" });
    expect(map.nodes.get("k")?.parent).toBe("b");
  });

  test("a lifted child that is out itself goes back under the restored card", () => {
    const map = build([root, how, ...real("a"), ...real("x", "a"), ...real("k", "x")]);
    applyEvent(map, { type: "removed", id: "x", reparent: true });
    applyEvent(map, { type: "removed", id: "k" });
    applyEvent(map, { type: "restored", id: "x" });
    applyEvent(map, { type: "restored", id: "k" });
    expect(map.nodes.get("k")?.parent).toBe("x");
  });

  test("a card with no parent and children cannot be reparented; what and how stay", () => {
    const map = build([root, how, ...real("a"), ...real("h1", "how")]);
    expect(checkEvent(map, { type: "removed", id: "what", reparent: true })).toContain("top card");
    expect(checkEvent(map, { type: "removed", id: "what" })).toContain("cannot be removed");
    expect(checkEvent(map, { type: "removed", id: "how", reparent: true })).toContain(
      "cannot be reparented",
    );
  });

  test("a ghost, a source, an unknown node and a bad flag are refused", () => {
    const map = build([
      root,
      how,
      card("g"),
      { type: "added", id: "s", kind: "source", title: "S", why: "w", finding: "f" },
    ]);
    expect(checkEvent(map, { type: "removed", id: "g" })).toContain("discard");
    applyEvent(map, accept("s"));
    expect(checkEvent(map, { type: "removed", id: "s" })).toContain("source");
    expect(checkEvent(map, { type: "removed", id: "zz" })).toContain("unknown");
    expect(checkEvent(map, { type: "removed", id: "" })).toContain("id");
    expect(checkEvent(map, { type: "removed", id: "what", reparent: "yes" })).toContain("reparent");
  });

  test("options and excerpts go with their card; a shared source stays", () => {
    const map = build([
      root,
      how,
      ...real("c"),
      ...real("d"),
      { type: "added", id: "o", kind: "option", title: "O", why: "w", why_not: "no" },
      { type: "added", id: "own", kind: "source", title: "S", why: "w", finding: "f" },
      { type: "added", id: "shared", kind: "source", title: "S", why: "w", finding: "f" },
      accept("o"),
      accept("own"),
      accept("shared"),
      { type: "linked", from: "o", to: "c", link: "alternative_to" },
      { type: "linked", from: "c", to: "own", link: "supported_by" },
      { type: "linked", from: "c", to: "shared", link: "supported_by" },
      { type: "linked", from: "d", to: "shared", link: "supported_by" },
    ]);
    applyEvent(map, { type: "removed", id: "c" });
    expect(
      removedNodes(map, "c")
        .map((n) => n.id)
        .sort(),
    ).toEqual(["c", "o", "own"]);
    expect(map.nodes.has("shared")).toBe(true);
    applyEvent(map, { type: "restored", id: "c" });
    expect(map.nodes.has("o")).toBe(true);
    expect(map.links).toHaveLength(4);
  });

  test("an option is removed alone", () => {
    const map = build([
      root,
      how,
      ...real("c"),
      { type: "added", id: "o", kind: "option", title: "O", why: "w", why_not: "no" },
      accept("o"),
      { type: "linked", from: "o", to: "c", link: "alternative_to" },
    ]);
    applyEvent(map, { type: "removed", id: "o" });
    expect(map.nodes.has("c")).toBe(true);
    expect(map.nodes.has("o")).toBe(false);
  });
});

describe("restore", () => {
  test("a restore of a card whose parent is still out names the parent", () => {
    const map = build([root, how, ...real("p"), ...real("c", "p")]);
    applyEvent(map, { type: "removed", id: "c" });
    applyEvent(map, { type: "removed", id: "p" });
    expect(checkEvent(map, { type: "restored", id: "c" })).toContain("restore #p first");
    expect(applyEvent(map, { type: "restored", id: "p" })).toBeUndefined();
    expect(applyEvent(map, { type: "restored", id: "c" })).toBeUndefined();
    expect(map.nodes.get("c")?.parent).toBe("p");
  });

  test("a node that went out with another card comes back only through it", () => {
    const map = example();
    applyEvent(map, { type: "removed", id: "session" });
    expect(checkEvent(map, { type: "restored", id: "session-ttl" })).toContain("restore #session");
    expect(checkEvent(map, { type: "restored", id: "login" })).toContain("not removed");
    expect(checkEvent(map, { type: "restored", id: "" })).toContain("id");
  });

  test("a link with an end in another removal waits until both ends are in", () => {
    const map = example();
    applyEvent(map, { type: "removed", id: "login" });
    applyEvent(map, { type: "removed", id: "session" });
    applyEvent(map, { type: "restored", id: "session" });
    expect(map.links).toEqual([]);
    applyEvent(map, { type: "restored", id: "login" });
    expect(map.links).toHaveLength(1);
  });

  test("the order of restores does not change the result", () => {
    const run = (order: string[]) => {
      const map = build([root, how, ...real("a"), ...real("b"), dep("a", "b")]);
      applyEvent(map, { type: "removed", id: "a" });
      applyEvent(map, { type: "removed", id: "b" });
      for (const id of order) applyEvent(map, { type: "restored", id });
      return JSON.stringify([[...map.nodes.keys()], map.links]);
    };
    expect(run(["a", "b"])).toBe(run(["b", "a"]));
  });
});

describe("outMessage", () => {
  test("names the removal for a root and for a node that went with it", () => {
    const map = example();
    expect(outMessage(map, "session")).toBeUndefined();
    applyEvent(map, { type: "removed", id: "session" });
    expect(outMessage(map, "session")).toContain("restore #session");
    expect(outMessage(map, "session-ttl")).toContain("restore #session");
  });
});
