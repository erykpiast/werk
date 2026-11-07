import { describe, expect, test } from "bun:test";
import { emptyMap, type MapState, type Node } from "../map/fold";
import { buildOpenCard, type CardView, cardView, HOME_CARD } from "./open-card";

const retry: CardView = {
  id: "retry",
  title: "Checkout retries",
  kind: "card",
  status: "decided",
  who: "you",
  why: "A failed charge\nmay succeed on a second try.",
  children: [{ id: "retry-cap", title: "Retries stop at three" }],
  dependsOn: [{ id: "payments", title: "Payments API" }],
};

describe("buildOpenCard", () => {
  test("a new agent gets the whole block", () => {
    const out = buildOpenCard({ id: "retry", card: retry, heard: undefined });
    expect(out.text).toBe(
      [
        "[the map is now at #retry — Checkout retries]",
        "kind: card",
        "status: decided",
        "who decides: you",
        "why: A failed charge may succeed on a second try.",
        'children: #retry-cap "Retries stop at three"',
        'depends_on: #payments "Payments API"',
      ].join("\n"),
    );
  });

  test("the same card for the same agent gets a one-line reminder", () => {
    const first = buildOpenCard({ id: "retry", card: retry, heard: undefined });
    const second = buildOpenCard({ id: "retry", card: retry, heard: first.heard });
    expect(second.text).toBe("[still on #retry — Checkout retries]");
    expect(second.heard).toBe(first.heard);
  });

  test("a changed card gets the whole block again", () => {
    const first = buildOpenCard({ id: "retry", card: retry, heard: undefined });
    const changed = { ...retry, status: "open" };
    const next = buildOpenCard({ id: "retry", card: changed, heard: first.heard });
    expect(next.text).toContain("[the map is now at #retry");
    expect(next.text).toContain("status: open");
  });

  test("a move to another card gets the whole block", () => {
    const first = buildOpenCard({ id: "retry", card: retry, heard: undefined });
    const other = { ...retry, id: "other", title: "Other" };
    const next = buildOpenCard({ id: "other", card: other, heard: first.heard });
    expect(next.text).toContain("[the map is now at #other — Other]");
  });

  test("a line the card has nothing for is left out", () => {
    const bare: CardView = {
      id: "a",
      title: "A",
      kind: "card",
      status: "open",
      why: "  ",
      children: [],
      dependsOn: [],
    };
    const out = buildOpenCard({ id: "a", card: bare, heard: undefined });
    expect(out.text).toBe("[the map is now at #a — A]\nkind: card\nstatus: open");
  });

  test("no open card names the home card", () => {
    const home = { ...retry, id: HOME_CARD, title: "Requirements" };
    for (const id of [undefined, ""]) {
      const out = buildOpenCard({ id, card: home, heard: undefined });
      expect(out.text.startsWith(`[the map is now at #${HOME_CARD} — Requirements]`)).toBe(true);
    }
  });

  test("an id the map does not hold is named as missing, and then reminded", () => {
    const first = buildOpenCard({ id: "gone", card: undefined, heard: undefined });
    expect(first.text).toBe("[the map is now at #gone — the map holds no card with this id]");
    const second = buildOpenCard({ id: "gone", card: undefined, heard: first.heard });
    expect(second.text).toBe("[still on #gone — the map holds no card with this id]");
  });
});

describe("cardView", () => {
  const node = (id: string, extra: Partial<Node> = {}): Node => ({
    id,
    kind: "card",
    title: `Title ${id}`,
    why: "why",
    body: "",
    status: "decided",
    ghost: false,
    ...extra,
  });

  function map(): MapState {
    const state = emptyMap();
    for (const n of [
      node("a", { who: "me" }),
      node("b", { parent: "a" }),
      node("g", { parent: "a", ghost: true }),
      node("o", { parent: "a", kind: "option" }),
      node("d"),
      node("p", { ghost: true, status: "open" }),
    ]) {
      state.nodes.set(n.id, n);
    }
    state.links.push(
      { from: "a", to: "d", type: "depends_on", why: "x" },
      { from: "a", to: "b", type: "supported_by", why: "x" },
      { from: "d", to: "a", type: "depends_on", why: "x" },
    );
    return state;
  }

  test("holds the children that are real cards and the depends_on targets", () => {
    const view = cardView(map(), "a");
    expect(view?.children).toEqual([{ id: "b", title: "Title b" }]);
    expect(view?.dependsOn).toEqual([{ id: "d", title: "Title d" }]);
    expect(view?.who).toBe("me");
  });

  test("a ghost card reads as proposed, and a missing card is undefined", () => {
    expect(cardView(map(), "p")?.status).toBe("proposed");
    expect(cardView(map(), "p")?.who).toBeUndefined();
    expect(cardView(map(), "nope")).toBeUndefined();
  });
});
