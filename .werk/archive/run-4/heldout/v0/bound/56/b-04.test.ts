import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { werk } from "./b-lib.ts";

const both = (r: { out: string; err: string }) => `${r.out}${r.err}`;

async function withMap<T>(body: (dir: string) => Promise<T>): Promise<T> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-b04-")));
  try {
    Bun.spawnSync(["git", "init", "--quiet"], { cwd: dir });
    mkdirSync(join(dir, ".werk"));
    return await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
/** The agent proposes the card and the person accepts it. */
async function person(dir: string, id: string) {
  const r = await werk(dir, "accept", id, "--actor", "you");
  if (r.code !== 0) throw new Error(`the person cannot accept '${id}': exit ${r.code}: ${both(r).trim()}`);
}
async function realCard(dir: string, id: string, title: string, ...extra: string[]) {
  const add = await werk(dir, "add", id, "--title", title, ...extra);
  expect(add.code).toBe(0);
  await person(dir, id);
}

test("04.1 a dependency needs a reason, and the reason shows under the link", () =>
  withMap(async (dir) => {
    await realCard(dir, "pricing", "Pricing");
    await realCard(dir, "invoice", "Invoice");
    const none = await werk(dir, "link", "invoice", "pricing", "--type", "depends_on");
    expect(none.code).toBe(1);
    expect(both(none)).toMatch(/depends_on link needs a reason/);
    const why1 = "The invoice shows the seat price that pricing defines.";
    expect((await werk(dir, "link", "invoice", "pricing", "--type", "depends_on", "--why", why1)).code).toBe(0);
    const lines = (await werk(dir, "show", "invoice")).out.split("\n");
    const i = lines.findIndex((l) => l.includes("depends_on") && l.includes("pricing"));
    expect(i).toBeGreaterThan(-1);
    expect(lines[i + 1]).toContain(why1);
    const why2 = "The invoice takes the seat price from pricing.";
    expect((await werk(dir, "link", "invoice", "pricing", "--type", "depends_on", "--why", why2)).code).toBe(0);
    const out = (await werk(dir, "show", "invoice")).out;
    expect(out).toContain(why2);
    expect(out).not.toContain(why1);
    expect(out.match(/depends_on -> pricing/g)?.length).toBe(1);
  }));

test("04.2 links and moves that would repeat or break the tree are refused", () =>
  withMap(async (dir) => {
    await realCard(dir, "billing", "Billing");
    await realCard(dir, "seats", "Seats", "--parent", "billing");
    await realCard(dir, "seat-count", "Seat count", "--parent", "seats");
    const a = await werk(dir, "link", "seat-count", "billing", "--type", "depends_on", "--why", "It counts seats for billing.");
    expect(a.code).toBe(1);
    expect(both(a)).toMatch(/billing.*ancestor|ancestor.*seat-count/);
    expect(both(a)).toMatch(/refines/);
    const b = await werk(dir, "link", "billing", "seats", "--type", "depends_on", "--why", "Billing uses the seat rule.");
    expect(b.code).toBe(1);
    expect(both(b)).toMatch(/seats.*descendant/);
    expect((await werk(dir, "link", "seats", "seats", "--type", "depends_on", "--why", "Itself.")).code).toBe(1);
    const before = (await werk(dir, "show", "billing")).out;
    const m = await werk(dir, "move", "billing", "--parent", "seat-count");
    expect(m.code).toBe(1);
    expect(both(m)).toMatch(/loop/);
    expect((await werk(dir, "show", "billing")).out).toBe(before);
    expect((await werk(dir, "show", "seat-count")).out).toContain("parent: seats");
  }));

test("04.3 a link between two ghosts is held until both are accepted", () =>
  withMap(async (dir) => {
    const why = "The email states the window that the refund rule sets.";
    expect((await werk(dir, "add", "refund-window", "--title", "Refund window")).code).toBe(0);
    expect((await werk(dir, "add", "refund-email", "--title", "Refund email")).code).toBe(0);
    expect((await werk(dir, "link", "refund-email", "refund-window", "--type", "depends_on", "--why", why)).code).toBe(0);
    const held = (await werk(dir, "show", "refund-email")).out;
    expect(held).toMatch(/depends_on -> refund-window.*held/);
    expect(held).toContain(why);
    await person(dir, "refund-window");
    expect((await werk(dir, "show", "refund-email")).out).toMatch(/depends_on -> refund-window.*held/);
    await person(dir, "refund-email");
    const live = (await werk(dir, "show", "refund-email")).out;
    expect(live).toContain("depends_on -> refund-window");
    expect(live).not.toMatch(/held/);
    expect((await werk(dir, "unlink", "refund-email", "refund-window", "--type", "depends_on")).code).toBe(0);
    expect((await werk(dir, "show", "refund-email")).out).not.toContain("refund-window");
    expect(readFileSync(join(dir, ".werk", "log.jsonl"), "utf8")).toContain('"linked"');
  }));

test("04.5 retitle of a decided card is refused and names the proposal", () =>
  withMap(async (dir) => {
    await realCard(dir, "currency", "Currency is dollar");
    const d = await werk(dir, "decide", "currency", "--actor", "you");
    if (d.code !== 0) throw new Error(`the card cannot be decided: exit ${d.code}: ${both(d).trim()}`);
    const r = await werk(dir, "retitle", "currency", "Currency is euro");
    expect(r.code).toBe(1);
    expect(both(r)).toMatch(/proposal/);
    expect((await werk(dir, "show", "currency")).out).toContain("Currency is dollar");
  }));

test("04.6 open cards change with one event per call and waivers need a reason", () =>
  withMap(async (dir) => {
    await realCard(dir, "tax-rule", "Tax rule", "--why", "Tax must be clear", "--body", "Tax is shown.");
    expect((await werk(dir, "retitle", "tax-rule", "Tax is added at checkout")).code).toBe(0);
    expect((await werk(dir, "show", "tax-rule")).out).toContain("Tax is added at checkout");
    const e = await werk(dir, "edit", "tax-rule", "--body", "Tax shows as its own line.", "--who", "me");
    expect(e.code).toBe(1);
    expect(both(e)).toMatch(/one call/);
    const s = (await werk(dir, "show", "tax-rule")).out;
    expect(s).toContain("Tax is shown.");
    expect(s).not.toContain("who: me");
    const nb = await werk(dir, "edit", "tax-rule", "--no-basis");
    expect(nb.code).toBe(1);
    expect(both(nb)).toMatch(/--no-basis "/);
    expect((await werk(dir, "edit", "tax-rule", "--no-basis", "Tax law is the only basis.")).code).toBe(0);
    expect((await werk(dir, "show", "tax-rule")).out).toContain("Tax law is the only basis.");
  }));
