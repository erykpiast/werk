import { describe, expect, test } from "bun:test";
import {
  buildMap,
  decideAgain,
  decidedCard,
  dependsOn,
  openCard,
  reopen,
} from "../../test/map-build";
import { type DoneTicket, planScope } from "./plan-scope";

/** A decided card whose body is given. */
function withBody(id: string, parent: string, body: string) {
  return [
    { type: "added", id, kind: "card", title: id, why: "w", body, parent },
    { type: "accepted", id },
    { type: "who_set", id, who: "me" },
    { type: "killed", id, form: "revisit" },
    { type: "status_set", id, status: "decided" },
  ];
}

/** The worked example of the plan scope card. */
function example() {
  return buildMap([
    ...decidedCard("app"),
    ...decidedCard("app-login", "app"),
    ...decidedCard("infra"),
    ...decidedCard("cdn", "infra"),
    ...decidedCard("mail", "infra"),
    dependsOn("app-login", "mail"),
    ...decidedCard("mail-retry", "mail"),
    ...openCard("mail-bounce", "mail"),
    ...decidedCard("queue"),
    dependsOn("mail-retry", "queue"),
  ]);
}

const ids = (scope: { id: string }[]) => scope.map((card) => card.id);

describe("plan scope", () => {
  test("the worked example gives the tiers of the card and no blocker", () => {
    const result = planScope(example(), [], new Map(), "app");
    expect(result.scope).toEqual([
      { id: "app", tier: 1, built: false },
      { id: "app-login", tier: 1, built: false },
      { id: "mail", tier: 1, built: false },
      { id: "mail-retry", tier: 2, built: false },
      { id: "queue", tier: 2, built: false },
    ]);
    expect(result.blockers).toEqual([]);
  });

  test("the built-scope example takes #mail in, built, and leaves #mail-retry out", () => {
    const done: DoneTicket[] = [{ cards: { mail: 7 } }];
    const result = planScope(example(), done, new Map([["mail", 7]]), "app");
    expect(result.scope).toEqual([
      { id: "app", tier: 1, built: false },
      { id: "app-login", tier: 1, built: false },
      { id: "mail", tier: 1, built: true },
    ]);
  });

  test("a card that changed after the done ticket is not built", () => {
    const done: DoneTicket[] = [{ cards: { mail: 7 } }, {}];
    const result = planScope(example(), done, new Map([["mail", 9]]), "app");
    expect(result.scope.find((card) => card.id === "mail")?.built).toBe(false);
    expect(ids(result.scope)).toContain("mail-retry");
  });

  test("a built subtree card is still walked and its children come in", () => {
    const done: DoneTicket[] = [{ cards: { app: 0 } }];
    const result = planScope(example(), done, new Map(), "app");
    expect(result.scope.slice(0, 2)).toEqual([
      { id: "app", tier: 1, built: true },
      { id: "app-login", tier: 1, built: false },
    ]);
  });

  test("a card id written in a subtree card's body is first tier", () => {
    const map = buildMap([
      ...decidedCard("app"),
      ...withBody("app-login", "app", "Mails go through #mail."),
      ...decidedCard("mail"),
    ]);
    const result = planScope(map, [], new Map(), "app");
    expect(result.scope.find((card) => card.id === "mail")?.tier).toBe(1);
  });

  test("an id in a title or why is first tier, and a stray id names nothing", () => {
    const map = buildMap([
      {
        type: "added",
        id: "app",
        kind: "card",
        title: "See #mail.",
        why: "Also #queue, #nope",
        parent: "what",
      },
      { type: "accepted", id: "app" },
      { type: "who_set", id: "app", who: "me" },
      { type: "killed", id: "app", form: "revisit" },
      { type: "status_set", id: "app", status: "decided" },
      ...decidedCard("mail"),
      ...decidedCard("queue"),
    ]);
    const result = planScope(map, [], new Map(), "app");
    expect(result.scope).toEqual([
      { id: "app", tier: 1, built: false },
      { id: "mail", tier: 1, built: false },
      { id: "queue", tier: 1, built: false },
    ]);
  });

  test("an open first-tier card is a blocker, and an open second-tier card is not", () => {
    const map = buildMap([
      ...decidedCard("app"),
      ...openCard("draft", "app"),
      ...decidedCard("mail"),
      dependsOn("app", "mail"),
      ...openCard("later", "mail"),
      ...openCard("deep"),
      dependsOn("mail", "deep"),
    ]);
    const result = planScope(map, [], new Map(), "app");
    expect(result.blockers).toEqual(["draft"]);
    expect(ids(result.scope)).toEqual(["app", "mail"]);
  });

  test("an open card does not let the walk go below it", () => {
    const map = buildMap([...openCard("app"), ...openCard("kid", "app")]);
    const result = planScope(map, [], new Map(), "app");
    expect(result).toEqual({ scope: [], blockers: ["app"] });
  });

  test("a proto first-tier card is a blocker", () => {
    const map = buildMap([
      ...decidedCard("app"),
      {
        type: "added",
        id: "p",
        kind: "card",
        title: "P",
        why: "w",
        parent: "app",
        status: "proto",
      },
      { type: "accepted", id: "p" },
    ]);
    expect(planScope(map, [], new Map(), "app").blockers).toEqual(["p"]);
  });

  test("a postponed card and a ghost never come in, and block nothing", () => {
    const map = buildMap([
      ...decidedCard("app"),
      ...decidedCard("later", "app"),
      reopen("later", "postponed", "not now"),
      { type: "added", id: "ghost", kind: "card", title: "G", why: "w", parent: "app" },
      ...decidedCard("mail"),
      dependsOn("app", "mail"),
      ...decidedCard("mail-x", "mail"),
      reopen("mail-x", "postponed", "not now"),
    ]);
    const result = planScope(map, [], new Map(), "app");
    expect(ids(result.scope)).toEqual(["app", "mail"]);
    expect(result.blockers).toEqual([]);
  });

  test("a stale card stays out without blocking", () => {
    const map = buildMap([
      ...decidedCard("app"),
      ...decidedCard("base"),
      ...decidedCard("lib"),
      dependsOn("lib", "base"),
      dependsOn("app", "lib"),
      reopen("base"),
      decideAgain("base"),
    ]);
    const result = planScope(map, [], new Map(), "app");
    expect(result).toEqual({ scope: [{ id: "app", tier: 1, built: false }], blockers: [] });
  });

  test("a card reached first as second tier becomes first tier when a subtree card links it", () => {
    const map = buildMap([
      ...decidedCard("app"),
      ...decidedCard("a", "app"),
      ...decidedCard("b", "app"),
      ...decidedCard("lib"),
      ...decidedCard("lib-kid", "lib"),
      dependsOn("a", "lib"),
      dependsOn("b", "lib-kid"),
    ]);
    const result = planScope(map, [], new Map(), "app");
    expect(result.scope.map(({ id, tier }) => [id, tier])).toEqual([
      ["app", 1],
      ["a", 1],
      ["b", 1],
      ["lib", 1],
      ["lib-kid", 1],
    ]);
  });

  test("a missing subtree gives an empty scope", () => {
    expect(planScope(example(), [], new Map(), "nope")).toEqual({ scope: [], blockers: [] });
  });

  test("a dependency cycle ends the walk", () => {
    const map = buildMap([
      ...decidedCard("app"),
      ...decidedCard("x"),
      ...decidedCard("y"),
      dependsOn("app", "x"),
      dependsOn("x", "y"),
      dependsOn("y", "x"),
    ]);
    expect(ids(planScope(map, [], new Map(), "app").scope)).toEqual(["app", "x", "y"]);
  });
});
