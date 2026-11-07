import { describe, expect, test } from "bun:test";
import { applyEvent, type Event, emptyMap, type MapState } from "./fold";
import "./events/accepted";
import "./events/added";
import "./events/discarded";
import "./events/linked";
import "./events/root-added";
import { planAccept, planDiscard } from "./accept";

function build(events: Event[]): MapState {
  const map = emptyMap();
  for (const event of events) {
    const rule = applyEvent(map, event);
    if (rule) throw new Error(rule);
  }
  return map;
}
const add = (id: string, kind: string, parent?: string): Event => ({
  type: "added",
  id,
  kind,
  title: id,
  why: "w",
  ...(parent ? { parent } : {}),
});
const link = (from: string, to: string, type: string): Event => ({
  type: "linked",
  from,
  to,
  link: type,
  why: "r",
});
const root: Event = { type: "root_added", id: "what", title: "W", why: "w" };
const ids = (events: Event[] | string) => (events as Event[]).map((e) => e.id);

/** The ghost-carry example: C with an excerpt and a source T, a shared source S, and D. */
const carry = () =>
  build([
    root,
    add("c", "card", "what"),
    add("s", "source"),
    add("d", "card", "what"),
    add("t", "source"),
    add("o", "option"),
    link("c", "t", "supported_by"),
    link("c", "s", "supported_by"),
    link("d", "s", "supported_by"),
    link("o", "d", "alternative_to"),
  ]);

describe("planDiscard", () => {
  test("drops the card, the source only it cites, and keeps the shared source", () => {
    expect(ids(planDiscard(carry(), "c"))).toEqual(["c", "t"]);
  });

  test("drops ghost children before their parent, with their options", () => {
    const map = build([
      root,
      add("p", "card", "what"),
      add("k", "card", "p"),
      add("o", "option"),
      link("o", "k", "alternative_to"),
    ]);
    expect(ids(planDiscard(map, "p"))).toEqual(["o", "k", "p"]);
  });

  test("a source cited by a remaining real card stays", () => {
    const map = build([
      root,
      add("c", "card", "what"),
      add("s", "source"),
      link("c", "s", "supported_by"),
      { type: "accepted", id: "s" },
    ]);
    expect(ids(planDiscard(map, "c"))).toEqual(["c"]);
  });

  test("refuses a real or unknown node and drops a lone option", () => {
    expect(planDiscard(carry(), "what")).toContain("real");
    expect(planDiscard(carry(), "zz")).toContain("unknown");
    expect(ids(planDiscard(carry(), "o"))).toEqual(["o"]);
  });
});

describe("planAccept", () => {
  test("a ghost child commits after its ghost parent, with its attachments", () => {
    const map = build([
      root,
      add("p", "card", "what"),
      add("k", "card", "p"),
      add("s", "source"),
      add("o", "option"),
      link("k", "s", "supported_by"),
      link("o", "k", "alternative_to"),
    ]);
    expect(ids(planAccept(map, "k"))).toEqual(["p", "k", "s", "o"]);
  });

  test("never takes a ghost the card depends on", () => {
    const map = build([
      root,
      add("a", "card", "what"),
      add("b", "card", "what"),
      link("a", "b", "depends_on"),
    ]);
    expect(ids(planAccept(map, "a"))).toEqual(["a"]);
  });

  test("accept D takes the shared source after C is gone", () => {
    expect(ids(planAccept(carry(), "d"))).toEqual(["d", "s", "o"]);
  });

  test("a lone source is accepted alone; a real or unknown node is refused", () => {
    expect(ids(planAccept(carry(), "t"))).toEqual(["t"]);
    expect(planAccept(carry(), "what")).toContain("not a proposed");
    expect(planAccept(carry(), "zz")).toContain("unknown");
  });
});
