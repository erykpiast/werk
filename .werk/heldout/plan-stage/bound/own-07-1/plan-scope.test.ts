// Held-out tests of plan-stage/04: the pure plan scope walk.
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const { buildMap, decidedCard, openCard, dependsOn, reopen } = await import(
  resolve(root, "test/map-build")
);
const { planScope } = await import(resolve(root, "server/ticket/plan-scope"));

const ids = (scope: { id: string }[]) => scope.map((c) => c.id);
const tier = (r: any, id: string) => r.scope.find((c: any) => c.id === id)?.tier;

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

describe("plan scope", () => {
  test("04.1 worked example lists each card by tier", () => {
    const r = planScope(example(), [], new Map(), "app");
    expect(r.scope.filter((c: any) => c.tier === 1).map((c: any) => c.id).sort()).toEqual([
      "app",
      "app-login",
      "mail",
    ]);
    expect(r.scope.filter((c: any) => c.tier === 2).map((c: any) => c.id).sort()).toEqual([
      "mail-retry",
      "queue",
    ]);
    for (const x of ["infra", "cdn", "mail-bounce"]) expect(ids(r.scope)).not.toContain(x);
    expect(r.blockers).toEqual([]);
    const tiers = r.scope.map((c: any) => c.tier);
    expect(tiers).toEqual([...tiers].sort());
  });

  test("04.2 built card comes in, nothing below it", () => {
    const r = planScope(example(), [{ cards: { mail: 7 } }], new Map([["mail", 7]]), "app");
    expect(r.scope.find((c: any) => c.id === "mail")?.built).toBe(true);
    expect(ids(r.scope)).not.toContain("mail-retry");
    expect(ids(r.scope)).not.toContain("queue");
    expect(r.blockers).not.toContain("mail");
  });

  test("04.3 built subtree card is walked, body card id comes in", () => {
    const map = buildMap([
      ...decidedCard("app"),
      ...decidedCard("app-login", "app"),
      { type: "added", id: "app2", kind: "card", title: "x", why: "w", parent: "what" },
      ...decidedCard("audit"),
    ]);
    // give #app a body that writes #audit
    const app = map.nodes.get("app");
    app.body = "Logins are recorded, see #audit.";
    const r = planScope(map, [{ cards: { app: 0 } }], new Map(), "app");
    expect(r.scope.find((c: any) => c.id === "app")).toMatchObject({ tier: 1, built: true });
    expect(tier(r, "app-login")).toBe(1);
    expect(tier(r, "audit")).toBe(1);
  });

  test("04.4 open card blocks only in the first tier", () => {
    const map = buildMap([
      ...decidedCard("app"),
      ...openCard("pay"),
      ...decidedCard("mail"),
      ...openCard("queue-config"),
      dependsOn("app", "pay"),
      dependsOn("app", "mail"),
      dependsOn("mail", "queue-config"),
    ]);
    const r = planScope(map, [], new Map(), "app");
    expect(r.blockers).toContain("pay");
    expect(r.blockers).not.toContain("queue-config");
    expect(ids(r.scope)).not.toContain("queue-config");
    expect(ids(r.scope)).toContain("mail");
  });

  test("04.5 postponed and ghost cards never come in", () => {
    const map = buildMap([
      ...decidedCard("app"),
      ...decidedCard("app-login", "app"),
      ...decidedCard("export"),
      ...decidedCard("export-csv", "export"),
      dependsOn("app", "export"),
      { type: "added", id: "old-auth", kind: "card", title: "Old", why: "w", parent: "what" },
      dependsOn("app-login", "old-auth"),
      reopen("export", "postponed", "later"),
    ]);
    const r = planScope(map, [], new Map(), "app");
    for (const x of ["export", "export-csv", "old-auth"]) {
      expect(ids(r.scope)).not.toContain(x);
      expect(r.blockers).not.toContain(x);
    }
  });
});
