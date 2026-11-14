import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { werk, withMap } from "./bind-lib.ts";

const both = (r: { out: string; err: string }) => `${r.out}${r.err}`;
type Dir = string;

/** Runs a werk command that must exit 0. */
async function ok(dir: Dir, ...args: string[]) {
  const r = await werk(dir, ...args);
  if (r.code !== 0) throw new Error(`werk ${args.join(" ")}: exit ${r.code}: ${both(r).trim()}`);
  return r;
}
/** A real card the person accepted. */
async function real(dir: Dir, id: string, title: string, ...extra: string[]) {
  await ok(dir, "add", id, "--title", title, ...extra);
  await ok(dir, "accept", id, "--actor", "you");
}
/** A decided card that stands on no basis and is decided by me. */
async function decidedRoot(dir: Dir, id = "root") {
  await real(dir, id, "Root decision");
  await ok(dir, "edit", id, "--who", "me");
  await ok(dir, "edit", id, "--no-basis", "the first decision");
  await ok(dir, "kill", id, "--form", "revisit");
  await ok(dir, "status", id, "decided");
}
const stateLine = async (dir: Dir, id: string) => (await ok(dir, "show", id)).out.split("\n")[0] as string;

test("04.5 retitle of a decided card is refused and names the proposal", () =>
  withMap(async (dir) => {
    await real(dir, "currency", "Currency is dollar");
    await ok(dir, "edit", "currency", "--who", "me");
    await ok(dir, "edit", "currency", "--no-basis", "first decision");
    await ok(dir, "kill", "currency", "--form", "revisit");
    await ok(dir, "status", "currency", "decided");
    const r = await werk(dir, "retitle", "currency", "Currency is euro");
    expect(r.code).toBe(1);
    expect(both(r)).toMatch(/proposal/);
    const shown = (await ok(dir, "show", "currency")).out;
    expect(shown).toContain("Currency is dollar");
    expect(shown).not.toContain("Currency is euro");
  }));

test("05.3 discarding a ghost card keeps a source that another card cites", () =>
  withMap(async (dir) => {
    await ok(dir, "add", "we-charge-per-seat", "--title", "We charge per seat");
    await ok(dir, "add", "invoice-seat-count", "--title", "The invoice shows the seat count");
    await ok(dir, "add", "pricing-survey", "--title", "Pricing survey", "--kind", "source");
    await ok(dir, "add", "churn-study", "--title", "Churn study", "--kind", "source");
    // The excerpt is quoted from a hand-written chat log.
    mkdirSync(join(dir, ".werk", "chats"), { recursive: true });
    writeFileSync(join(dir, ".werk", "chats", "talk.jsonl"), `${JSON.stringify({ role: "user", text: "We should charge per seat." })}\n`);
    await ok(dir, "quote", "we-charge-per-seat", "talk", "--text", "charge per seat");
    await ok(dir, "link", "we-charge-per-seat", "pricing-survey", "--type", "supported_by");
    await ok(dir, "link", "invoice-seat-count", "pricing-survey", "--type", "supported_by");
    await ok(dir, "link", "we-charge-per-seat", "churn-study", "--type", "supported_by");

    await ok(dir, "discard", "we-charge-per-seat");
    expect((await werk(dir, "show", "we-charge-per-seat")).code).toBe(1);
    expect((await werk(dir, "show", "churn-study")).code).toBe(1);
    const log = (await Bun.file(join(dir, ".werk", "log.jsonl")).text()).split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const excerpts = log.filter((e) => e.kind === "excerpt").map((e) => e.id);
    expect(excerpts.length).toBe(1);
    for (const id of excerpts) expect((await werk(dir, "show", id)).code).toBe(1);
    expect(await stateLine(dir, "pricing-survey")).toContain("[ghost]");
    expect(await stateLine(dir, "invoice-seat-count")).toContain("[ghost]");
    expect((await ok(dir, "show", "invoice-seat-count")).out).toContain("parent: what");

    await ok(dir, "accept", "invoice-seat-count", "--actor", "you");
    expect(await stateLine(dir, "invoice-seat-count")).not.toContain("ghost");
    expect(await stateLine(dir, "pricing-survey")).not.toContain("ghost");
    const proof = (await ok(dir, "show", "invoice-seat-count")).out.split("\n").find((l) => l.includes("supported_by -> pricing-survey")) ?? "";
    expect(proof).not.toBe("");
    expect(proof).not.toMatch(/held/);
  }));

test("06.1 a bare card is refused with every missing fact, then decided after the fixes", () =>
  withMap(async (dir) => {
    await decidedRoot(dir);
    await real(dir, "we-charge-per-seat", "We charge per seat", "--body", "Every seat is billed.");
    const before = (await ok(dir, "show", "we-charge-per-seat")).out;
    const r = await werk(dir, "status", "we-charge-per-seat", "decided");
    expect(r.code).toBe(1);
    const text = both(r);
    const entries = [...text.matchAll(/^\d+\. (\w+):/gm)].map((m) => m[1]);
    expect(entries).toEqual(["who", "basis", "option", "kill"]);
    expect(text).toContain("werk edit we-charge-per-seat --who");
    expect(text).toContain("werk link we-charge-per-seat");
    expect(text).toContain("werk add we-charge-per-seat:opt0 --kind option");
    expect(text).toContain("werk kill we-charge-per-seat --form revisit");
    expect(await stateLine(dir, "we-charge-per-seat")).toContain("[open]");

    await ok(dir, "edit", "we-charge-per-seat", "--who", "you");
    await ok(dir, "link", "we-charge-per-seat", "root", "--type", "depends_on", "--why", "It stands on the root.");
    await ok(dir, "add", "we-charge-per-seat:opt0", "--kind", "option", "--title", "Charge per order", "--why", "Orders vary too much.");
    await ok(dir, "accept", "we-charge-per-seat:opt0", "--actor", "you");
    await ok(dir, "link", "we-charge-per-seat:opt0", "we-charge-per-seat", "--type", "alternative_to");
    await ok(dir, "kill", "we-charge-per-seat", "--form", "revisit");
    const done = await werk(dir, "status", "we-charge-per-seat", "decided");
    expect(done.code, both(done)).toBe(0);
    const after = (await ok(dir, "show", "we-charge-per-seat")).out;
    expect(after.split("\n")[0]).toContain("[decided]");
    expect(after).toContain("We charge per seat");
    expect(after).toContain("Every seat is billed.");
    expect(before).toContain("We charge per seat");
  }));

test("06.2 a card decided by me needs no option", () =>
  withMap(async (dir) => {
    await decidedRoot(dir);
    await real(dir, "me-card", "Decided by me", "--parent", "root");
    await ok(dir, "edit", "me-card", "--who", "me");
    await ok(dir, "kill", "me-card", "--form", "revisit");
    const r = await werk(dir, "status", "me-card", "decided");
    expect(r.code, both(r)).toBe(0);
    expect(await stateLine(dir, "me-card")).toContain("[decided]");
  }));

test("06.3 a card whose parent is open waits and nothing is marked", () =>
  withMap(async (dir) => {
    await real(dir, "invoices-eur", "Invoices are in EUR");
    await real(dir, "pdf-seat-column", "The invoice PDF has a seat column", "--parent", "invoices-eur", "--body", "Words stay.");
    await ok(dir, "edit", "pdf-seat-column", "--who", "you");
    await ok(dir, "add", "pdf-seat-column:opt0", "--kind", "option", "--title", "No seat column");
    await ok(dir, "accept", "pdf-seat-column:opt0", "--actor", "you");
    await ok(dir, "link", "pdf-seat-column:opt0", "pdf-seat-column", "--type", "alternative_to");
    await ok(dir, "kill", "pdf-seat-column", "--form", "revisit");
    const before = (await ok(dir, "show", "pdf-seat-column")).out;
    const r = await werk(dir, "status", "pdf-seat-column", "decided");
    expect(r.code).toBe(1);
    expect(both(r)).toMatch(/basis[\s\S]*invoices-eur/);
    expect(both(r)).toContain("invoices-eur (open)");
    expect(await stateLine(dir, "pdf-seat-column")).toContain("[open]");
    const after = (await ok(dir, "show", "pdf-seat-column")).out;
    expect(after).toContain("status: open");
    expect(after).not.toMatch(/decided|stale|reopen|amend/i);
    expect(after).toBe(before);
  }));

test("06.4 a waiver needs a written reason, and the reason prints with the card", () =>
  withMap(async (dir) => {
    await decidedRoot(dir);
    await real(dir, "waived", "Pricing", "--parent", "root");
    await ok(dir, "edit", "waived", "--who", "you");
    await ok(dir, "kill", "waived", "--form", "revisit");
    const empty = await werk(dir, "edit", "waived", "--unchallenged", "");
    expect(empty.code).toBe(1);
    const r = await werk(dir, "status", "waived", "decided");
    expect(r.code).toBe(1);
    expect(await stateLine(dir, "waived")).toContain("[open]");
    await ok(dir, "edit", "waived", "--unchallenged", "Pricing was fixed by contract");
    const done = await werk(dir, "status", "waived", "decided");
    expect(done.code, both(done)).toBe(0);
    const shown = (await ok(dir, "show", "waived")).out;
    expect(shown.split("\n")[0]).toContain("[decided]");
    expect(shown).toContain("Pricing was fixed by contract");
  }));

test("06.5 a kill criterion without its words is refused, and criteria list in the order recorded", () =>
  withMap(async (dir) => {
    await real(dir, "card", "A card");
    const bad = await werk(dir, "kill", "card", "--form", "no-metric");
    expect(bad.code).not.toBe(0);
    expect((await ok(dir, "show", "card")).out).not.toContain("kill criteria");
    await ok(dir, "kill", "card", "--form", "manual", "--text", "Author reruns the pricing test");
    await ok(dir, "kill", "card", "--form", "revisit");
    const lines = (await ok(dir, "show", "card")).out.split("\n");
    const at = lines.findIndex((l) => l === "kill criteria:");
    expect(at).toBeGreaterThan(-1);
    expect(lines[at + 1]).toMatch(/1\. manual.*Author reruns the pricing test/);
    expect(lines[at + 2]).toMatch(/2\. revisit/);
    expect(lines[at + 3] ?? "").not.toMatch(/^\s+\d+\./);
  }));
