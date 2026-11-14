import { expect, test } from "bun:test";
import { accept, both, ghost, logLines, realCard, werk, withMap } from "./h-lib.ts";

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
    expect(both(a)).toMatch(/billing/);
    expect(both(a)).toMatch(/ancestor/);
    expect(both(a)).toMatch(/already says it/);
    const b = await werk(dir, "link", "billing", "seats", "--type", "depends_on", "--why", "Billing uses the seat rule.");
    expect(b.code).toBe(1);
    expect(both(b)).toMatch(/descendant/);
    const c = await werk(dir, "link", "seats", "seats", "--type", "depends_on", "--why", "Itself.");
    expect(c.code).toBe(1);
    const parentOf = async (id: string) => (await werk(dir, "show", id)).out.match(/^parent: (.*)$/m)?.[1];
    const billingParent = await parentOf("billing");
    const m = await werk(dir, "move", "billing", "--parent", "seat-count");
    expect(m.code).toBe(1);
    expect(both(m)).toMatch(/loop/);
    expect(await parentOf("billing")).toBe(billingParent);
    expect(await parentOf("seat-count")).toBe("seats");
  }));

test("04.3 a link between two ghosts is held until both are accepted", () =>
  withMap(async (dir) => {
    await ghost(dir, "refund-window", "Refund window");
    await ghost(dir, "refund-email", "Refund email");
    const why = "The email states the window that the refund rule sets.";
    expect((await werk(dir, "link", "refund-email", "refund-window", "--type", "depends_on", "--why", why)).code).toBe(0);
    const lines = (await werk(dir, "show", "refund-email")).out.split("\n");
    const i = lines.findIndex((l) => l.includes("depends_on -> refund-window"));
    expect(i).toBeGreaterThan(-1);
    expect(lines[i]).toMatch(/held/);
    expect(lines[i + 1]).toContain(why);
    expect((await accept(dir, "refund-window")).code).toBe(0);
    expect((await werk(dir, "show", "refund-email")).out).toMatch(/depends_on -> refund-window.*held/);
    expect((await accept(dir, "refund-email")).code).toBe(0);
    const live = (await werk(dir, "show", "refund-email")).out;
    expect(live).toContain("depends_on -> refund-window");
    expect(live).not.toMatch(/held/);
    expect((await werk(dir, "unlink", "refund-email", "refund-window", "--type", "depends_on")).code).toBe(0);
    expect((await werk(dir, "show", "refund-email")).out).not.toContain("refund-window");
    expect(logLines(dir).some((l) => l.includes('"linked"'))).toBe(true);
  }));

test("04.5 retitle of a decided card is refused and names the proposal", () =>
  withMap(async (dir) => {
    // A decided card exists only through the status operation and its contract check of four facts.
    await realCard(dir, "currency", "Currency is dollar");
    await realCard(dir, "currency-base", "Currency base");
    const step = async (...args: string[]) => {
      const r = await werk(dir, ...args);
      if (r.code !== 0) throw new Error(`the card cannot be decided: werk ${args.join(" ")}: exit ${r.code}: ${both(r).trim()}`);
    };
    await step("edit", "currency", "--who", "me");
    await step("link", "currency", "currency-base", "--type", "depends_on", "--why", "The currency follows the base.");
    await step("kill", "currency", "--form", "manual", "--text", "Revisit when we sell outside the US.");
    await step("status", "currency", "decided");
    const r = await werk(dir, "retitle", "currency", "Currency is euro");
    expect(r.code).toBe(1);
    expect(both(r)).toMatch(/propos/i);
    const show = (await werk(dir, "show", "currency")).out;
    expect(show).toContain("Currency is dollar");
    expect(show).not.toContain("Currency is euro");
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
    expect((await werk(dir, "show", "tax-rule")).out).toMatch(/waived: Tax law is the only basis\./);
  }));
