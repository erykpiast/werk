import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { werk, withMap } from "./bind-lib.ts";

const both = (r: { out: string; err: string }) => `${r.out}${r.err}`;
const ok = async (dir: string, ...args: string[]) => {
  const r = await werk(dir, ...args);
  if (r.code !== 0) throw new Error(`werk ${args.join(" ")} failed: exit ${r.code}: ${both(r).trim()}`);
  return r;
};

/** A decided card with one option, a kill criterion, and a placement-only parent waived as its basis. */
async function decidedCard(dir: string, id: string, title: string, body: string) {
  await ok(dir, "add", id, "--title", title, "--why", "a reason", "--body", body);
  await ok(dir, "add", `${id}:opt0`, "--kind", "option", "--title", "Charge per seat", "--why", "the first choice");
  await ok(dir, "link", `${id}:opt0`, id, "--type", "alternative_to");
  await ok(dir, "accept", id, "--actor", "you");
  await ok(dir, "edit", id, "--who", "you");
  await ok(dir, "edit", id, "--no-basis", "the card stands on the top card");
  await ok(dir, "kill", id, "--form", "revisit");
  await ok(dir, "status", id, "decided");
}
const ops = (list: unknown[]) => JSON.stringify(list);

test("07.1 a proposal that leaves out a block of the body is refused", () =>
  withMap(async (dir) => {
    const [a, b, c] = ["Count per calendar month.", "Part-time seats count as one.", "Trial seats are not counted."];
    await decidedCard(dir, "seats", "Seats are counted each month", `${a}\n\n${b}\n\n${c}`);
    const r = await werk(dir, "propose", "seats", "--ops", ops([{ tag: "kept", old: a }, { tag: "elaborated", old: b, new: "Part-time seats count as one seat." }]));
    expect(r.code).toBe(1);
    expect(both(r)).toContain(c);
    expect(both(r)).toMatch(/risk|vanish/i);
    const show = (await werk(dir, "show", "seats")).out;
    expect(show).not.toMatch(/pending change/);
  }));

test("07.2 a pending change shows as an inline diff and the accept commits it", () =>
  withMap(async (dir) => {
    await decidedCard(dir, "billing", "Billing", "Charge per seat.\n\nBill each month.");
    await ok(dir, "add", "invoice", "--title", "Invoice");
    await ok(dir, "link", "invoice", "billing", "--type", "depends_on", "--why", "The invoice bills as billing says.");
    await ok(dir, "accept", "invoice", "--actor", "you");
    await ok(dir, "propose", "billing", "--ops", ops([
      { tag: "kept", old: "Charge per seat." },
      { tag: "elaborated", old: "Bill each month.", new: "Bill each month in advance." },
      { tag: "new", new: "Annual plans are billed once." },
    ]));
    const show = (await werk(dir, "show", "billing")).out;
    expect(show.match(/Charge per seat\./g)?.length).toBe(1);
    expect(show).not.toMatch(/^Bill each month in advance\.$/m);
    expect(show).toContain("[-");
    expect(show).toMatch(/\{\+[^]*in advance[^]*\+\}/);
    expect(show).toContain("{+Annual plans are billed once.+}");
    await ok(dir, "accept", "billing", "--actor", "you");
    const after = (await werk(dir, "show", "billing")).out;
    expect(after).toContain("Bill each month in advance.");
    expect(after).toContain("Annual plans are billed once.");
    expect(after).toContain("[decided]");
    const dep = (await werk(dir, "show", "invoice")).out;
    expect(dep, "the dependent card carries no stale mark").toMatch(/stale/i);
    expect(dep).toMatch(/amended/);
  }));

test("07.3 the last option of a decided card cannot be removed, but a replacement lets it go", () =>
  withMap(async (dir) => {
    await decidedCard(dir, "pricing", "Pricing", "Charge per seat.");
    const first = await werk(dir, "remove", "pricing:opt0");
    expect(first.code, both(first)).toBe(1);
    expect(both(first)).toMatch(/no option/i);
    expect(both(await werk(dir, "show", "pricing:opt0"))).toContain("pricing:opt0");
    await ok(dir, "add", "pricing:opt1", "--kind", "option", "--title", "Charge per account", "--why", "the other choice");
    await ok(dir, "link", "pricing:opt1", "pricing", "--type", "alternative_to");
    await ok(dir, "accept", "pricing:opt1", "--actor", "you");
    await ok(dir, "remove", "pricing:opt0");
    expect((await werk(dir, "show", "pricing")).out).toContain("[decided]");
  }));

test("07.4 an accept that fails the contract check does not commit the change", () =>
  withMap(async (dir) => {
    // The top card `what` is decided from the start and has no kill criterion.
    const before = (await werk(dir, "show", "what")).out;
    expect(before).toContain("[decided]");
    expect(before).not.toContain("kill criteria");
    await ok(dir, "propose", "what", "--who", "me", "--no-basis", "the top card has no parent", "--ops", ops([{ tag: "new", new: "The product counts seats." }]));
    const refused = await werk(dir, "accept", "what", "--actor", "you");
    expect(refused.code).toBe(1);
    expect(both(refused)).toMatch(/kill/);
    expect(both(refused)).toContain("werk kill what");
    const kept = (await werk(dir, "show", "what")).out;
    expect(kept).toContain("[decided]");
    expect(kept).not.toMatch(/^The product counts seats\.$/m);
    await ok(dir, "kill", "what", "--form", "revisit");
    await ok(dir, "accept", "what", "--actor", "you");
    expect((await werk(dir, "show", "what")).out).toContain("The product counts seats.");
  }));

test("07.5 a discard drops the pending change", () =>
  withMap(async (dir) => {
    await decidedCard(dir, "plan", "Old title", "Old body.");
    await ok(dir, "add", "user", "--title", "User card");
    await ok(dir, "link", "user", "plan", "--type", "depends_on", "--why", "The user card relies on plan.");
    await ok(dir, "accept", "user", "--actor", "you");
    await ok(dir, "propose", "plan", "--title", "New title", "--ops", ops([{ tag: "elaborated", old: "Old body.", new: "New body." }]));
    expect((await werk(dir, "show", "plan")).out).toContain("pending change");
    await ok(dir, "discard", "plan");
    const show = (await werk(dir, "show", "plan")).out;
    expect(show).toContain("Old title");
    expect(show).toContain("Old body.");
    expect(show).not.toContain("New title");
    expect(show).not.toContain("New body.");
    expect(show).not.toMatch(/pending change/);
    expect(show).toContain("[decided]");
    expect((await werk(dir, "show", "user")).out).not.toMatch(/stale/i);
  }));

test("05.3 discarding a ghost card keeps a source that another card cites", () =>
  withMap(async (dir) => {
    await ok(dir, "add", "we-charge-per-seat", "--title", "We charge per seat");
    await ok(dir, "add", "invoice-seat-count", "--title", "The invoice shows the seat count");
    await ok(dir, "add", "pricing-survey", "--title", "Pricing survey", "--kind", "source");
    await ok(dir, "add", "churn-study", "--title", "Churn study", "--kind", "source");
    await ok(dir, "link", "we-charge-per-seat", "pricing-survey", "--type", "supported_by");
    await ok(dir, "link", "invoice-seat-count", "pricing-survey", "--type", "supported_by");
    await ok(dir, "link", "we-charge-per-seat", "churn-study", "--type", "supported_by");
    mkdirSync(join(dir, ".werk", "chats"), { recursive: true });
    writeFileSync(join(dir, ".werk", "chats", "talk.jsonl"), `${JSON.stringify({ role: "user", text: "We should charge per seat." })}\n`);
    const quote = await werk(dir, "quote", "we-charge-per-seat", "talk", "--text", "charge per seat");
    expect(quote.code, `no way to quote an excerpt: ${both(quote).trim()}`).toBe(0);
    await ok(dir, "discard", "we-charge-per-seat");
    expect((await werk(dir, "show", "we-charge-per-seat")).code).toBe(1);
    expect((await werk(dir, "show", "churn-study")).code).toBe(1);
    expect((await werk(dir, "show", "pricing-survey")).out).toContain("[ghost]");
    expect((await werk(dir, "show", "invoice-seat-count")).out).toContain("[ghost]");
    await ok(dir, "accept", "invoice-seat-count", "--actor", "you");
    expect((await werk(dir, "show", "invoice-seat-count")).out.split("\n")[0]).not.toContain("ghost");
    expect((await werk(dir, "show", "pricing-survey")).out.split("\n")[0]).not.toContain("ghost");
    const proof = (await werk(dir, "show", "invoice-seat-count")).out.split("\n").find((l) => l.includes("supported_by -> pricing-survey")) ?? "";
    expect(proof).not.toBe("");
    expect(proof).not.toMatch(/held/);
  }));
