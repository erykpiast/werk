// The named behaviours of the build gate. See #ui-build-button and #plan-scope.
import { expect, test } from "bun:test";
import { buildMap, decidedCard, dependsOn, openCard } from "../../test/map-build";
import { buildGate } from "./build-gate";

test("a decided card with no open first-tier card is enabled", () => {
  const map = buildMap([...decidedCard("app"), ...decidedCard("app-login", "app")]);
  expect(buildGate(map, [], new Map(), "app")).toEqual({ enabled: true, blockers: [] });
});

test("an open card in the first tier disables the gate and is named as a blocker", () => {
  const map = buildMap([
    ...decidedCard("app"),
    ...decidedCard("app-login", "app"),
    ...openCard("mail", "app"),
    dependsOn("app-login", "mail"),
  ]);
  const gate = buildGate(map, [], new Map(), "app");
  expect(gate?.enabled).toBe(false);
  expect(gate?.blockers.map((b) => b.id)).toEqual(["mail"]);
});

test("an open card in the second tier blocks nothing", () => {
  const map = buildMap([
    ...decidedCard("app"),
    ...decidedCard("mail"),
    dependsOn("app", "mail"),
    ...decidedCard("mail-retry", "mail"),
    ...openCard("mail-bounce", "mail"),
  ]);
  // mail-bounce is below mail, which the subtree links, so it is second tier.
  expect(buildGate(map, [], new Map(), "app")?.enabled).toBe(true);
});

test("an open card or an absent card has no gate", () => {
  const map = buildMap([...openCard("draft")]);
  expect(buildGate(map, [], new Map(), "draft")).toBeUndefined();
  expect(buildGate(map, [], new Map(), "none")).toBeUndefined();
});
