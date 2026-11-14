import { expect, test } from "bun:test";
import { both, decided, ok, werk, withMap } from "./z-lib.ts";

test("07.2 a pending change shows as an inline diff and the accept commits it", () =>
  withMap(async (dir) => {
    await decided(dir, "plan", "Pricing plan", "Charge per seat.\n\nBill each month.", "Charge per account");
    await ok(dir, "add", "invoice", "--title", "Invoice layout");
    await ok(dir, "accept", "invoice", "--actor", "you");
    await ok(dir, "link", "invoice", "plan", "--type", "depends_on", "--why", "it bills the plan");
    const ops = JSON.stringify([
      { tag: "kept", old: "Charge per seat." },
      { tag: "elaborated", old: "Bill each month.", new: "Bill each month in advance." },
      { tag: "new", new: "Annual plans are billed once." },
    ]);
    await ok(dir, "propose", "plan", "--ops", ops);
    const shown = (await werk(dir, "show", "plan")).out;
    expect(shown.match(/Charge per seat\./g)?.length, "the body is shown once, as one diff").toBe(1);
    expect(shown).toContain("[-Bill each month.-]{+Bill each month in advance.+}");
    expect(shown).toContain("{+Annual plans are billed once.+}");
    await ok(dir, "accept", "plan", "--actor", "you");
    const after = (await werk(dir, "show", "plan")).out;
    expect(after).toContain("Bill each month in advance.");
    expect(after).toContain("Annual plans are billed once.");
    expect(after).not.toContain("{+");
    expect(after.split("\n")[0]).toContain("[decided]");
    const dependent = both(await werk(dir, "show", "invoice"));
    expect(dependent, "the dependent card carries no stale mark").toMatch(/stale/i);
    expect(dependent).toContain("amended");
  }));
