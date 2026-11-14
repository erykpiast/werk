import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { accept, both, ghost, logLines, realCard, werk, withMap } from "./h-lib.ts";

const eventsOf = (dir: string, type: string) =>
  logLines(dir)
    .map((l) => JSON.parse(l) as { type: string; id?: string })
    .filter((e) => e.type === type);

test("05.1 accept without the person as actor changes nothing", () =>
  withMap(async (dir) => {
    await ghost(dir, "we-charge-per-seat", "We charge per seat");
    const before = logLines(dir).length;
    const r = await werk(dir, "accept", "we-charge-per-seat");
    expect(r.code).toBe(1);
    const agent = await werk(dir, "accept", "we-charge-per-seat", "--actor", "agent");
    expect(agent.code).toBe(1);
    expect(logLines(dir).length).toBe(before);
    const show = (await werk(dir, "show", "we-charge-per-seat")).out;
    expect(show).toMatch(/\[ghost\]/);
    // The ghost is in no count: the top card does not count it as a real child.
    const top = (await werk(dir, "show")).out;
    const row = top.split("\n").find((l) => l.includes("we-charge-per-seat")) ?? "";
    expect(row).toMatch(/ghost/);
  }));

test("05.2 accepting a ghost under a ghost parent makes the chain real and a held link live", () =>
  withMap(async (dir) => {
    await realCard(dir, "pricing", "Pricing");
    await ghost(dir, "billing-model", "Billing model", "--parent", "pricing");
    await ghost(dir, "we-charge-per-seat", "We charge per seat", "--parent", "billing-model");
    await ghost(dir, "charge-per-order", "Charge per order", "--kind", "option");
    await ghost(dir, "pricing-survey", "Pricing survey", "--kind", "source");
    expect((await werk(dir, "link", "charge-per-order", "we-charge-per-seat", "--type", "alternative_to")).code).toBe(0);
    expect((await werk(dir, "link", "we-charge-per-seat", "pricing-survey", "--type", "supported_by")).code).toBe(0);
    await realCard(dir, "invoice-format", "Invoice format");
    const dep = (to: string) => werk(dir, "link", "we-charge-per-seat", to, "--type", "depends_on", "--why", `It needs ${to}.`);
    expect((await dep("invoice-format")).code).toBe(0);
    expect((await werk(dir, "show", "we-charge-per-seat")).out).toMatch(/depends_on -> invoice-format.*held/);
    await ghost(dir, "usage-tiers", "Usage tiers");
    expect((await dep("usage-tiers")).code).toBe(0);

    const r = await accept(dir, "we-charge-per-seat");
    expect(r.code).toBe(0);
    const state = async (id: string) => (await werk(dir, "show", id)).out.split("\n")[0];
    expect(await state("we-charge-per-seat")).toContain("[open]");
    expect(await state("billing-model")).not.toContain("ghost");
    expect(await state("charge-per-order")).not.toContain("ghost");
    expect(await state("pricing-survey")).not.toContain("ghost");
    const page = (await werk(dir, "show", "we-charge-per-seat")).out.split("\n");
    const proof = page.find((l) => l.includes("supported_by -> pricing-survey")) ?? "";
    expect(proof).not.toBe("");
    expect(proof).not.toMatch(/held/);
    const live = page.find((l) => l.includes("depends_on -> invoice-format")) ?? "";
    expect(live).not.toBe("");
    expect(live).not.toMatch(/held/);
    expect(page.find((l) => l.includes("depends_on -> usage-tiers"))).toMatch(/held/);
    expect(await state("usage-tiers")).toContain("ghost");
    const accepted = eventsOf(dir, "accepted").map((e) => e.id as string).filter((id) => id !== "pricing" && id !== "invoice-format");
    expect(accepted.sort()).toEqual(["billing-model", "charge-per-order", "pricing-survey", "we-charge-per-seat"]);
    const order = eventsOf(dir, "accepted").map((e) => e.id);
    expect(order.indexOf("billing-model")).toBeLessThan(order.indexOf("we-charge-per-seat"));
  }));

test("05.3 discarding a ghost card keeps a source that another card cites", () =>
  withMap(async (dir) => {
    await ghost(dir, "we-charge-per-seat", "We charge per seat");
    await ghost(dir, "invoice-seat-count", "The invoice shows the seat count");
    await ghost(dir, "pricing-survey", "Pricing survey", "--kind", "source");
    await ghost(dir, "churn-study", "Churn study", "--kind", "source");
    for (const [from, to] of [
      ["we-charge-per-seat", "pricing-survey"],
      ["invoice-seat-count", "pricing-survey"],
      ["we-charge-per-seat", "churn-study"],
    ])
      expect((await werk(dir, "link", from as string, to as string, "--type", "supported_by")).code).toBe(0);
    // A ghost excerpt is quoted for the card from a hand-written chat log.
    mkdirSync(join(dir, ".werk", "chats"), { recursive: true });
    writeFileSync(
      join(dir, ".werk", "chats", "talk.jsonl"),
      `${JSON.stringify({ role: "user", text: "We should charge per seat." })}\n`,
    );
    const quote = await werk(dir, "quote", "we-charge-per-seat", "talk", "--text", "charge per seat");
    if (quote.code !== 0) throw new Error(`the agent cannot quote an excerpt: exit ${quote.code}: ${both(quote).trim()}`);

    const gone = await werk(dir, "discard", "we-charge-per-seat");
    expect(gone.code).toBe(0);
    expect((await werk(dir, "show", "we-charge-per-seat")).code).toBe(1);
    expect((await werk(dir, "show", "churn-study")).code).toBe(1);
    expect((await werk(dir, "show", "pricing-survey")).out).toContain("[ghost]");
    expect((await werk(dir, "show", "invoice-seat-count")).out).toContain("[ghost]");
    expect((await accept(dir, "invoice-seat-count")).code).toBe(0);
    expect((await werk(dir, "show", "invoice-seat-count")).out.split("\n")[0]).not.toContain("ghost");
    expect((await werk(dir, "show", "pricing-survey")).out.split("\n")[0]).not.toContain("ghost");
    const proof = (await werk(dir, "show", "invoice-seat-count")).out.split("\n").find((l) => l.includes("supported_by -> pricing-survey")) ?? "";
    expect(proof).not.toBe("");
    expect(proof).not.toMatch(/held/);
  }));

test("05.4 a note written before a discard and a new proposal is labelled as about earlier words", () =>
  withMap(async (dir) => {
    await ghost(dir, "export", "Export is its own command");
    expect((await werk(dir, "say", "export", "Say what the export writes.", "--actor", "you")).code).toBe(0);
    expect((await werk(dir, "discard", "export")).code).toBe(0);
    await ghost(dir, "export", "Export writes every order as one file");
    const lines = async () => (await werk(dir, "show", "export")).out.split("\n");
    const at = (ls: string[], s: string) => ls.findIndex((l) => l.includes(s));
    let ls = await lines();
    expect(at(ls, "Say what the export writes.")).toBeGreaterThan(-1);
    expect(at(ls, "proposed again")).toBeGreaterThan(at(ls, "Say what the export writes."));
    expect((await werk(dir, "say", "export", "Good, name the file.", "--actor", "you")).code).toBe(0);
    ls = await lines();
    expect(at(ls, "Good, name the file.")).toBeGreaterThan(at(ls, "proposed again"));
    const inbox = (await werk(dir, "inbox")).out.split("\n").filter(Boolean);
    expect(inbox.length).toBe(2);
    expect(inbox[0]).toMatch(/^\[\d+\] export /);
    expect(inbox[0]).toContain("Say what the export writes.");
    expect(inbox[0]).toMatch(/earlier words/);
    expect(inbox[1]).toContain("Good, name the file.");
    expect(inbox[1]).not.toMatch(/earlier words/);
    const seq = (l: string) => Number(l.match(/^\[(\d+)\]/)?.[1]);
    expect(seq(inbox[0] as string)).toBeLessThan(seq(inbox[1] as string));
  }));
