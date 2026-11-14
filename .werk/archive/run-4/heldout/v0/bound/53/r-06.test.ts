import { expect, test } from "bun:test";
import { both, decidedCard, ok, optionFor, realCard, werk, withProject } from "./r-lib.ts";

const cardLine = (shown: string) => shown.split("\n")[0] as string;

test("06.1 a bare card is refused with every missing fact, then decided after the fixes", () =>
  withProject(async (dir) => {
    await decidedCard(dir, "root", "The root decision");
    await realCard(dir, "seat", "We charge per seat", "--body", "Every user costs one seat.");
    const before = (await ok(dir, "show", "seat")).out;

    const refused = await werk(dir, "status", "seat", "decided");
    expect(refused.code).toBe(1);
    const text = both(refused);
    const entries = [...text.matchAll(/^\d+\. (\w+):/gm)].map((m) => m[1]);
    expect(entries).toEqual(["who", "basis", "option", "kill"]);
    // Each entry carries a werk command that fixes it, with the card id filled in.
    expect(text).toMatch(/werk edit seat --who/);
    expect(text).toMatch(/werk link seat <decided-card> --type depends_on/);
    expect(text).toMatch(/werk add seat:opt0 --kind option/);
    expect(text).toMatch(/werk kill seat --form revisit/);
    expect(cardLine((await ok(dir, "show", "seat")).out)).toContain("[open]");

    await ok(dir, "edit", "seat", "--who", "you");
    await ok(dir, "link", "seat", "root", "--type", "depends_on", "--why", "the price rule stands on the root");
    await ok(dir, "add", "seat:opt0", "--kind", "option", "--title", "A flat fee", "--why", "it was rejected");
    await ok(dir, "link", "seat:opt0", "seat", "--type", "alternative_to");
    await ok(dir, "accept", "seat:opt0", "--actor", "you");
    await ok(dir, "kill", "seat", "--form", "revisit");
    const decided = await werk(dir, "status", "seat", "decided");
    expect(decided.code, both(decided)).toBe(0);
    const after = (await ok(dir, "show", "seat")).out;
    expect(cardLine(after)).toContain("[decided]");
    expect(after).toContain("We charge per seat");
    expect(after).toContain("Every user costs one seat.");
    expect(before).toContain("We charge per seat");
  }));

test("06.2 a card decided by me needs no option", () =>
  withProject(async (dir) => {
    await decidedCard(dir, "root", "The root decision");
    await realCard(dir, "mine", "A card that I decide", "--parent", "root");
    await ok(dir, "edit", "mine", "--who", "me");
    await ok(dir, "kill", "mine", "--form", "revisit");
    const r = await werk(dir, "status", "mine", "decided");
    expect(r.code, both(r)).toBe(0);
    expect(cardLine((await ok(dir, "show", "mine")).out)).toContain("[decided]");
  }));

test("06.3 a card whose parent is open waits and nothing is marked", () =>
  withProject(async (dir) => {
    await realCard(dir, "invoices-eur", "Invoices are in EUR");
    await realCard(dir, "pdf-seat-column", "The invoice PDF has a seat column", "--parent", "invoices-eur", "--body", "One column.");
    await ok(dir, "edit", "pdf-seat-column", "--who", "you");
    await optionFor(dir, "pdf-seat-column");
    await ok(dir, "kill", "pdf-seat-column", "--form", "revisit");
    const before = (await ok(dir, "show", "pdf-seat-column")).out;

    const r = await werk(dir, "status", "pdf-seat-column", "decided");
    expect(r.code).toBe(1);
    expect(both(r)).toMatch(/basis: the card waits on its basis: invoices-eur \(open\)/);
    const after = (await ok(dir, "show", "pdf-seat-column")).out;
    expect(cardLine(after)).toContain("[open]");
    expect(after).not.toMatch(/decided|stale|paused|postponed/);
    expect(after).toBe(before);
  }));

test("06.4 a waiver needs a written reason, and the reason prints with the card", () =>
  withProject(async (dir) => {
    await decidedCard(dir, "root", "The root decision");
    await realCard(dir, "price", "Pricing is per seat", "--parent", "root");
    await ok(dir, "edit", "price", "--who", "you");
    await ok(dir, "kill", "price", "--form", "revisit");

    const empty = await werk(dir, "edit", "price", "--unchallenged", "");
    expect(empty.code).toBe(1);
    const stillRefused = await werk(dir, "status", "price", "decided");
    expect(stillRefused.code).toBe(1);
    expect(cardLine((await ok(dir, "show", "price")).out)).toContain("[open]");

    await ok(dir, "edit", "price", "--unchallenged", "Pricing was fixed by contract");
    const r = await werk(dir, "status", "price", "decided");
    expect(r.code, both(r)).toBe(0);
    const shown = (await ok(dir, "show", "price")).out;
    expect(cardLine(shown)).toContain("[decided]");
    expect(shown).toContain("Pricing was fixed by contract");
  }));

test("06.5 a kill criterion without its words is refused, and criteria list in the order recorded", () =>
  withProject(async (dir) => {
    await decidedCard(dir, "root", "The root decision");
    await realCard(dir, "price", "Pricing is per seat", "--parent", "root");
    const refused = await werk(dir, "kill", "price", "--form", "no-metric");
    expect(refused.code).not.toBe(0);
    expect((await ok(dir, "show", "price")).out).not.toContain("kill criteria");

    await ok(dir, "kill", "price", "--form", "manual", "--text", "Author reruns the pricing test");
    await ok(dir, "kill", "price", "--form", "revisit");
    const shown = (await ok(dir, "show", "price")).out;
    const lines = shown.split("\n");
    const at = lines.findIndex((l) => l.startsWith("kill criteria"));
    expect(at).toBeGreaterThan(-1);
    expect(lines[at + 1]).toMatch(/1\. manual: Author reruns the pricing test/);
    expect(lines[at + 2]).toMatch(/2\. revisit/);
    expect(lines[at + 3] ?? "").not.toMatch(/^\s+3\./);
  }));
