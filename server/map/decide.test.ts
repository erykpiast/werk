import { describe, expect, test } from "bun:test";
import { basisOf, decideCheck, formatRefusal, lastOptionRule } from "./decide";
import { applyEvent, type Event, emptyMap, type MapState } from "./fold";
import "./events/added";
import "./events/killed";
import "./events/linked";
import "./events/root-added";
import "./events/status-set";
import "./events/waived";
import "./events/who-set";

function build(events: Event[]): MapState {
  const map = emptyMap();
  const all: Event[] = [
    { type: "root_added", id: "what", title: "W", why: "w" },
    { type: "added", id: "p", kind: "card", title: "P", why: "w", parent: "what" },
    { type: "added", id: "x", kind: "card", title: "X", why: "w", parent: "p" },
    ...events,
  ];
  for (const event of all) {
    const rule = applyEvent(map, event);
    if (rule !== undefined) throw new Error(rule);
  }
  return map;
}

const facts = (map: MapState, id = "x") => decideCheck(map, id).map((m) => m.fact);

describe("decide check", () => {
  test("a bare card under an open parent misses all four facts, in order, with fixes naming the card", () => {
    const missing = decideCheck(build([]), "x");
    expect(missing.map((m) => m.fact)).toEqual(["who", "basis", "option", "kill"]);
    const text = formatRefusal("x", missing);
    expect(text).toContain("4 missing");
    expect(text).toContain("fix: werk who x you|me|prototype");
    expect(text).toContain("fix: werk status p decided");
    expect(text).toContain("werk link x:opt0 x --type alternative_to");
    expect(text).toContain("or: werk waive x --fact option");
    expect(text).toContain("werk kill x --form metric");
    expect(text).toContain("or: werk kill x --form revisit");
  });

  test("the four fixes make the card pass", () => {
    const map = build([
      { type: "who_set", id: "p", who: "me" },
      { type: "killed", id: "p", form: "revisit" },
      { type: "status_set", id: "p", status: "decided" },
      { type: "who_set", id: "x", who: "you" },
      { type: "added", id: "x:o", kind: "option", title: "O", why: "", why_not: "loses" },
      { type: "linked", from: "x:o", to: "x", link: "alternative_to" },
      { type: "killed", id: "x", form: "manual", text: "try it" },
    ]);
    expect(decideCheck(map, "x")).toEqual([]);
  });

  test("who me needs no option, and the unchallenged statement stands in for one", () => {
    const base: Event[] = [{ type: "killed", id: "x", form: "revisit" }];
    expect(facts(build([...base, { type: "who_set", id: "x", who: "me" }]))).toEqual(["basis"]);
    expect(facts(build([...base, { type: "who_set", id: "x", who: "prototype" }]))).toEqual([
      "basis",
    ]);
    expect(facts(build([...base, { type: "who_set", id: "x", who: "you" }]))).toEqual([
      "basis",
      "option",
    ]);
    const waived: Event = { type: "waived", id: "x", fact: "option", reason: "none weighed" };
    expect(facts(build([...base, { type: "who_set", id: "x", who: "you" }, waived]))).toEqual([
      "basis",
    ]);
  });

  test("an open depends_on target is named in the basis entry", () => {
    const map = build([
      { type: "added", id: "t", kind: "card", title: "T", why: "w", parent: "what" },
      { type: "linked", from: "x", to: "t", link: "depends_on", why: "takes t" },
      { type: "who_set", id: "x", who: "me" },
      { type: "killed", id: "x", form: "revisit" },
    ]);
    const missing = decideCheck(map, "x");
    expect(missing.map((m) => m.fact)).toEqual(["basis"]);
    expect(missing[0]?.problem).toContain("#p is open");
    expect(missing[0]?.problem).toContain("#t is open");
    expect(missing[0]?.fixes).toEqual(["werk status p decided", "werk status t decided"]);
  });

  test("a real card counts only a real basis, and a ghost counts held links too", () => {
    const map = build([
      { type: "added", id: "t", kind: "card", title: "T", why: "w", parent: "what" },
      { type: "linked", from: "x", to: "t", link: "depends_on", why: "takes t" },
    ]);
    const x = map.nodes.get("x");
    const t = map.nodes.get("t");
    const p = map.nodes.get("p");
    if (!x || !t || !p) throw new Error("setup");
    expect(basisOf(map, x)).toEqual(["p", "t"]);
    p.ghost = false;
    x.ghost = false;
    expect(basisOf(map, x)).toEqual(["p"]);
    t.ghost = false;
    expect(basisOf(map, x)).toEqual(["p", "t"]);
  });

  test("a card with no parent and no waiver has no basis; a waiver fills it", () => {
    const map = build([]);
    const x = map.nodes.get("x");
    if (!x) throw new Error("setup");
    delete x.parent;
    expect(decideCheck(map, "x")[1]?.fixes[0]).toContain("werk waive x --fact basis");
    x.noBasis = "root";
    expect(facts(map)).toEqual(["who", "option", "kill"]);
  });

  test("an unknown card has nothing missing", () => {
    expect(decideCheck(build([]), "nope")).toEqual([]);
  });
});

describe("last option rule", () => {
  const withOption = (extra: Event[] = []) =>
    build([
      { type: "added", id: "o", kind: "option", title: "O", why: "w" },
      { type: "linked", from: "o", to: "x", link: "alternative_to" },
      ...extra,
    ]);

  test("refuses taking the last option from a decided card that needs one", () => {
    const map = withOption();
    expect(lastOptionRule(map, "x", "o")).toBeUndefined();
    const x = map.nodes.get("x");
    if (!x) throw new Error("setup");
    x.status = "decided";
    expect(lastOptionRule(map, "x", "o")).toContain("last option");
    x.unchallenged = "none weighed";
    expect(lastOptionRule(map, "x", "o")).toBeUndefined();
    delete x.unchallenged;
    x.who = "me";
    expect(lastOptionRule(map, "x", "o")).toBeUndefined();
  });

  test("allows it while another option stays", () => {
    const map = withOption([
      { type: "added", id: "o2", kind: "option", title: "O2", why: "w" },
      { type: "linked", from: "o2", to: "x", link: "alternative_to" },
    ]);
    const x = map.nodes.get("x");
    if (x) x.status = "decided";
    expect(lastOptionRule(map, "x", "o")).toBeUndefined();
  });
});
