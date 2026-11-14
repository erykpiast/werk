import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { werk } from "./b-lib.ts";

const both = (r: { out: string; err: string }) => `${r.out}${r.err}`;

async function withMap<T>(body: (dir: string) => Promise<T>): Promise<T> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-x-")));
  try {
    Bun.spawnSync(["git", "init", "--quiet"], { cwd: dir });
    mkdirSync(join(dir, ".werk"));
    return await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const ok = async (dir: string, ...args: string[]) => {
  const r = await werk(dir, ...args);
  if (r.code !== 0) throw new Error(`werk ${args.join(" ")} failed: exit ${r.code}: ${both(r).trim()}`);
  return r;
};
/** A decided card with one option and a kill criterion. */
async function decided(dir: string, id: string, title: string, body: string, option = "Charge per seat") {
  await ok(dir, "add", id, "--title", title, "--body", body);
  await ok(dir, "edit", id, "--who", "you");
  await ok(dir, "edit", id, "--no-basis", "it is a root requirement");
  await ok(dir, "add", `${id}:opt0`, "--kind", "option", "--title", option);
  await ok(dir, "link", `${id}:opt0`, id, "--type", "alternative_to");
  await ok(dir, "kill", id, "--form", "revisit");
  await ok(dir, "accept", id, "--actor", "you");
  await ok(dir, "status", id, "decided");
}
const head = (out: string) => out.split("\n")[0] ?? "";

test("05.3 discarding a ghost card keeps a source that another card cites", () =>
  withMap(async (dir) => {
    await ok(dir, "add", "seat", "--title", "We charge per seat");
    await ok(dir, "add", "invoice", "--title", "The invoice shows the seat count");
    await ok(dir, "add", "survey", "--title", "Pricing survey", "--kind", "source");
    await ok(dir, "add", "churn", "--title", "Churn study", "--kind", "source");
    await ok(dir, "link", "seat", "survey", "--type", "supported_by");
    await ok(dir, "link", "invoice", "survey", "--type", "supported_by");
    await ok(dir, "link", "seat", "churn", "--type", "supported_by");
    // The ghost excerpt: quoted for the card from a hand-written chat log.
    mkdirSync(join(dir, ".werk", "chats"), { recursive: true });
    writeFileSync(join(dir, ".werk", "chats", "talk.jsonl"), `${JSON.stringify({ role: "user", text: "We should charge per seat." })}\n`);
    await ok(dir, "quote", "seat", "talk", "--text", "charge per seat");

    await ok(dir, "discard", "seat");
    expect((await werk(dir, "show", "seat")).code).toBe(1);
    expect((await werk(dir, "show", "churn")).code).toBe(1);
    expect(head((await werk(dir, "show", "survey")).out)).toContain("ghost");
    const invoice = await werk(dir, "show", "invoice");
    expect(head(invoice.out)).toContain("ghost");
    expect(invoice.out).toContain("parent: what");
    await ok(dir, "accept", "invoice", "--actor", "you");
    expect(head((await werk(dir, "show", "invoice")).out)).not.toContain("ghost");
    expect(head((await werk(dir, "show", "survey")).out)).not.toContain("ghost");
    // The page of the card shows the source as proof.
    const page = await werk(dir, "show", "invoice");
    expect(page.out).toContain("supported_by -> survey");
  }));

test("07.2 a pending change shows as an inline diff and the accept commits it", () =>
  withMap(async (dir) => {
    await decided(dir, "plan", "Pricing plan", "Charge per seat.\n\nBill each month.");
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
    // One diff, not two copies of the body.
    expect(shown.match(/Charge per seat\./g)?.length).toBe(1);
    // The changed words: removed text in [- -], added text in {+ +}.
    expect(shown).toMatch(/\[-Bill each month\.-\]\{\+Bill each month in advance\.\+\}/);
    expect(shown).toContain("{+Annual plans are billed once.+}");
    await ok(dir, "accept", "plan", "--actor", "you");
    const after = (await werk(dir, "show", "plan")).out;
    expect(after).toContain("Bill each month in advance.");
    expect(after).toContain("Annual plans are billed once.");
    expect(after).not.toContain("{+");
    expect(head(after)).toContain("[decided]");
    const dep = both(await werk(dir, "show", "invoice"));
    expect(dep, "the dependent card carries no stale mark").toMatch(/stale/i);
    expect(dep).toContain("amended");
  }));

test("07.3 the last option of a decided card cannot be removed, but a replacement lets it go", () =>
  withMap(async (dir) => {
    await decided(dir, "pricing", "Pricing", "Charge per seat.");
    const r = await werk(dir, "remove", "pricing:opt0");
    expect(r.code).toBe(1);
    expect(both(r)).toMatch(/no option/);
    expect((await werk(dir, "show", "pricing:opt0")).code).toBe(0);
    await ok(dir, "add", "pricing:opt1", "--kind", "option", "--title", "Charge per account");
    await ok(dir, "link", "pricing:opt1", "pricing", "--type", "alternative_to");
    await ok(dir, "accept", "pricing:opt1", "--actor", "you");
    await ok(dir, "remove", "pricing:opt0");
    expect(head((await werk(dir, "show", "pricing")).out)).toContain("[decided]");
    expect(both(await werk(dir, "show", "pricing"))).not.toMatch(/stale/i);
  }));
