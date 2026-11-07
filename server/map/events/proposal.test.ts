import { describe, expect, test } from "bun:test";
import { buildMap, decidedCard, dependsOn, openCard } from "../../../test/map-build";
import { planAccept } from "../accept";
import { applyEvent, checkEvent, type Event, registerEventType } from "../fold";
import { proposalAccepted } from "./proposal-accepted";
import { proposalDiscarded } from "./proposal-discarded";
import { proposed } from "./proposed";
import { removalProposed } from "./removal-proposed";
import { removed } from "./removed";
import { restored } from "./restored";
import { retitled } from "./retitled";

const map = (events: Event[]) => {
  for (const type of [
    proposed,
    proposalAccepted,
    proposalDiscarded,
    removalProposed,
    removed,
    restored,
    retitled,
  ]) {
    registerEventType(type);
  }
  return buildMap(events);
};
const propose = (id: string, extra: Record<string, unknown>): Event => ({
  type: "proposed",
  id,
  ...extra,
});

describe("proposed", () => {
  test("refuses an unknown or ghost node, a second change and an empty or bad change", () => {
    const m = map([
      ...openCard("a"),
      { type: "added", id: "g", kind: "card", title: "G", why: "w", parent: "what" },
    ]);
    expect(checkEvent(m, propose("", { why: "x" }))).toContain("card id");
    expect(checkEvent(m, propose("zz", { why: "x" }))).toContain("unknown");
    expect(checkEvent(m, propose("g", { why: "x" }))).toContain("ghost");
    expect(checkEvent(m, propose("a", {}))).toContain("changes the title");
    expect(checkEvent(m, propose("a", { title: " " }))).toContain("title");
    expect(checkEvent(m, propose("a", { why: 1 }))).toContain("text");
    expect(checkEvent(m, propose("a", { who: "them" }))).toContain("who decides");
    expect(checkEvent(m, propose("a", { no_basis: " " }))).toContain("no_basis");
    expect(checkEvent(m, propose("a", { links: [] }))).toContain("object");
    expect(checkEvent(m, propose("a", { links: { b: " " } }))).toContain("needs text");
    expect(checkEvent(m, propose("a", { links: { b: "x" } }))).toContain("no depends_on link");
    expect(checkEvent(m, propose("a", { ops: [] }))).toBeUndefined();
    expect(applyEvent(m, propose("a", { why: "x" }))).toBeUndefined();
    expect(checkEvent(m, propose("a", { why: "y" }))).toContain("already has a pending");
    expect(checkEvent(m, { type: "retitled", id: "a", title: "T" })).toContain("pending change");
  });

  test("an option takes no proposal of words", () => {
    const m = map([
      ...openCard("a"),
      { type: "added", id: "o", kind: "option", title: "O", why: "w" },
      { type: "accepted", id: "o" },
    ]);
    expect(checkEvent(m, propose("o", { why: "x" }))).toContain("not a card");
  });
});

describe("proposal accept", () => {
  test("an open card takes the words and marks nothing", () => {
    const m = map([...openCard("a"), ...openCard("b"), dependsOn("b", "a")]);
    applyEvent(m, propose("a", { title: "New", why: "W2" }));
    const events = planAccept(m, "a") as Event[];
    expect(events.map((e) => e.type)).toEqual(["proposal_accepted"]);
    for (const e of events) expect(applyEvent(m, e)).toBeUndefined();
    expect(m.nodes.get("a")).toMatchObject({ title: "New", why: "W2" });
    expect(m.nodes.get("a")?.pending).toBeUndefined();
    expect(m.changes).toEqual([]);
  });

  test("a decided card is amended, marks the next hop, and a body without a kill criterion is refused", () => {
    const m = map([...decidedCard("a"), ...decidedCard("b"), dependsOn("b", "a")]);
    applyEvent(m, propose("a", { body: undefined, ops: [{ tag: "new", new: "Added." }] }));
    const node = m.nodes.get("a");
    if (node) node.kill = [];
    const refused = checkEvent(m, { type: "proposal_accepted", id: "a", date: "2026-11-07" });
    expect(refused).toContain("kill");
    if (node) node.kill = [{ form: "revisit", words: {}, state: "unmonitored" }];
    expect(checkEvent(m, { type: "proposal_accepted", id: "a" })).toContain("date");
    expect(
      applyEvent(m, { type: "proposal_accepted", id: "a", date: "2026-11-07" }),
    ).toBeUndefined();
    expect(m.nodes.get("a")).toMatchObject({ status: "decided", body: "Added." });
    expect(m.changes).toMatchObject([{ id: "a", reason: "amended", why: "changed: body" }]);
  });

  test("a proposal with no pending change or a gone link is refused", () => {
    const m = map([...openCard("a")]);
    expect(checkEvent(m, { type: "proposal_accepted", id: "" })).toContain("card id");
    expect(checkEvent(m, { type: "proposal_accepted", id: "zz" })).toContain("unknown");
    expect(checkEvent(m, { type: "proposal_accepted", id: "a" })).toContain("no pending");
    expect(checkEvent(m, { type: "proposal_discarded", id: "" })).toContain("node id");
    expect(checkEvent(m, { type: "proposal_discarded", id: "zz" })).toContain("unknown");
    expect(checkEvent(m, { type: "proposal_discarded", id: "a" })).toContain("no pending");
    expect(planAccept(m, "a")).toContain("no pending change");
  });

  test("a removal is accepted as the person's own removal and a restore brings the card back", () => {
    const m = map(openCard("a"));
    expect(checkEvent(m, { type: "removal_proposed", id: "a", reparent: 1 })).toContain(
      "true or false",
    );
    expect(checkEvent(m, { type: "removal_proposed", id: "what" })).toContain("top card");
    applyEvent(m, { type: "removal_proposed", id: "a", reparent: true });
    expect(m.nodes.get("a")?.pending).toEqual({ removal: { reparent: true } });
    expect(checkEvent(m, { type: "proposal_accepted", id: "a" })).toContain(
      "no pending change of words",
    );
    for (const e of planAccept(m, "a") as Event[]) expect(applyEvent(m, e)).toBeUndefined();
    expect(m.nodes.has("a")).toBe(false);
    applyEvent(m, { type: "restored", id: "a" });
    expect(m.nodes.get("a")?.pending).toBeUndefined();
  });
});
