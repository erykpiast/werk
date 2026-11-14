// Held-out tests of plan-stage/09: the prompts of the spec writer and the ticket writer.
// There is no plan operation yet, so the prompts are built from the plan scope of a real map.
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const { buildMap, decidedCard, dependsOn } = await import(resolve(root, "test/map-build"));
const { planScope } = await import(resolve(root, "server/ticket/plan-scope"));
const { specPrompt, ticketPrompt } = await import(resolve(root, "server/ticket/plan-prompt"));

function example() {
  return buildMap([
    ...decidedCard("app"),
    ...decidedCard("app-login", "app"),
    ...decidedCard("infra"),
    ...decidedCard("cdn", "infra"),
    ...decidedCard("mail", "infra"),
    dependsOn("app-login", "mail"),
    ...decidedCard("mail-retry", "mail"),
    ...decidedCard("queue"),
    dependsOn("mail-retry", "queue"),
  ]);
}

/** The prompt input of a subtree, made from the map the way the plan scope sees it. */
function input(map: any, subtree: string, done: any[] = [], versions = new Map<string, number>(), extra: object = {}) {
  const { scope } = planScope(map, done, versions, subtree);
  const inScope = new Set(scope.map((c: any) => c.id));
  const text = (id: string) => `text-of-${id}`;
  for (const id of inScope) map.nodes.get(id).body = text(id);
  return {
    subtree,
    scope: scope.map((c: any) => {
      const n = map.nodes.get(c.id);
      return { id: c.id, tier: c.tier, built: c.built, title: n.title, status: n.status, why: n.why, body: n.body };
    }),
    index: [...map.nodes.values()]
      .filter((n: any) => n.kind === "card" && !inScope.has(n.id) && n.id !== "what")
      .map((n: any) => ({ id: n.id, title: n.title })),
    outputFile: "/out/spec.md",
    answersFile: "/out/answers.json",
    ...extra,
  };
}

describe("plan prompts", () => {
  test("09.1 first tier in full before second tier, with status and built flag", () => {
    const text = specPrompt(input(example(), "app"));
    const at = (s: string) => text.indexOf(s);
    for (const id of ["app", "app-login", "mail", "mail-retry", "queue"]) {
      expect(at(`text-of-${id}`)).toBeGreaterThan(-1);
      expect(text).toContain(`#${id} — ${id.toUpperCase()}`);
    }
    for (const first of ["app", "app-login", "mail"])
      for (const second of ["mail-retry", "queue"])
        expect(at(`text-of-${first}`)).toBeLessThan(at(`text-of-${second}`));
    for (const id of ["app", "app-login", "mail", "mail-retry", "queue"]) {
      const from = at(`#${id} — ${id.toUpperCase()}`);
      expect(text.slice(from, from + 200)).toMatch(/status: decided; (not built|built)/);
    }
  });

  test("09.2 built card in full with flag; outside card only in the index", () => {
    const map = example();
    const text = specPrompt(input(map, "app", [{ cards: { "mail-retry": 0 } }]));
    // mail-retry is built only when it is in scope: it is a second-tier card here
    const i = text.indexOf("#mail-retry — MAIL-RETRY");
    expect(i).toBeGreaterThan(-1);
    expect(text.slice(i, i + 120)).toContain("status: decided; built");
    expect(text).toContain("text-of-mail-retry");
    expect(text).toContain("- #cdn — CDN");
    expect(text).not.toContain("text-of-cdn");
    expect(text).not.toContain("#cdn — CDN\nstatus");
  });

  test("09.3 no target and a target", () => {
    const none = specPrompt(input(example(), "app"));
    const some = specPrompt(input(example(), "app", [], new Map(), { target: "/repos/known-target" }));
    expect(none).toContain("no target repository");
    expect(none).toContain("cards alone");
    expect(none).not.toContain("/repos/known-target");
    expect(some).toContain("/repos/known-target");
    expect(some).not.toContain("no target repository");
  });

  test("09.4 second plan: spec rule, existing tickets, next number, cards to cite", () => {
    const base = input(example(), "app");
    const spec = "# Spec\n\n## User stories\n\n1. a\n2. b\n3. c\n4. d\n";
    const sp = specPrompt({ ...base, existingSpec: spec });
    expect(sp).toContain(spec.trim());
    expect(sp).toMatch(/still holds keeps its number/);
    expect(sp).toMatch(/new story takes the next number after the highest/);
    const tp = ticketPrompt({
      ...base,
      spec,
      ticketFolder: "/out/tickets",
      existingTickets: [
        { file: "01-login.md", column: "done", archived: false, text: "title: Login" },
        { file: "02-reopen.md", column: "ready", archived: false, text: "title: Reopen" },
        { file: "03-old.md", column: "blocked", archived: true, text: "title: Old" },
      ],
      nextNumber: 4,
      mustCite: ["app-login", "mail"],
      checks: ["test"],
    });
    expect(tp).toContain("01-login.md (column: done)");
    expect(tp).toContain("02-reopen.md (column: ready)");
    expect(tp).toMatch(/03-old\.md \(column: blocked, archived\)/);
    expect(tp).not.toMatch(/01-login\.md[^\n]*archived/);
    expect(tp).toMatch(/Next free ticket number\s+4/);
    expect(tp).toContain("- #app-login");
    expect(tp).toContain("- #mail");
  });

  test("09.5 retry prompt names every problem; first attempt names none", () => {
    const base = {
      ...input(example(), "app"),
      spec: "1. a",
      ticketFolder: "/out/tickets",
      existingTickets: [],
      nextNumber: 1,
      mustCite: ["mail"],
      checks: ["test"],
    };
    const p1 = "02-reopen.md: the cites line names an unknown card";
    const p2 = "no ticket cites card #mail";
    const retry = ticketPrompt({ ...base, problems: [p1, p2] });
    expect(retry).toContain(p1);
    expect(retry).toContain(p2);
    const first = ticketPrompt(base);
    expect(first).not.toContain(p1);
    expect(first).not.toContain(p2);
    expect(first).not.toMatch(/roblems? of the last attempt/);
  });
});
