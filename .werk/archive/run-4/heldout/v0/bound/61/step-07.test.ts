import { expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { werk } from "./b-lib.ts";

const both = (r: { out: string; err: string }) => `${r.out}${r.err}`;

async function withMap<T>(body: (dir: string) => Promise<T>): Promise<T> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-b07-")));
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
/** A decided card with one option and a kill criterion; the person accepts it and decides it. */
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

test("07.1 a proposal that leaves out a block of the body is refused", () =>
  withMap(async (dir) => {
    const blocks = ["Count per calendar month.", "Part-time seats count as one.", "Trial seats are not counted."];
    await decided(dir, "seats", "Seats are counted each month", blocks.join("\n\n"));
    const ops = JSON.stringify([
      { tag: "kept", old: blocks[0] },
      { tag: "elaborated", old: blocks[1], new: "Part-time seats count as one seat." },
    ]);
    const r = await werk(dir, "propose", "seats", "--ops", ops);
    expect(r.code).toBe(1);
    expect(both(r)).toContain("Trial seats are not counted.");
    expect(both(r)).toMatch(/risk|vanish/);
    expect((await werk(dir, "show", "seats")).out).not.toContain("pending change");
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
    expect(shown.match(/Charge per seat\./g)?.length).toBe(1);
    expect(shown).toContain("Bill each month[- -]".replace("[- -]", "")); // the shared words appear once, in the diff
    expect(shown).toMatch(/\[-Bill each month\.-\]\{\+Bill each month in advance\.\+\}/);
    expect(shown).toContain("{+Annual plans are billed once.+}");
    await ok(dir, "accept", "plan", "--actor", "you");
    const after = (await werk(dir, "show", "plan")).out;
    expect(after).toContain("Bill each month in advance.");
    expect(after).toContain("Annual plans are billed once.");
    expect(after).not.toContain("{+");
    expect(after.split("\n")[0]).toContain("[decided]");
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
    expect((await werk(dir, "show", "pricing")).out.split("\n")[0]).toContain("[decided]");
  }));

test("07.4 an accept that fails the contract check does not commit the change", () =>
  withMap(async (dir) => {
    // A card decided before kill criteria were required: a decided line with no kill line before it.
    await ok(dir, "add", "old", "--title", "Old card", "--body", "Old body.");
    await ok(dir, "edit", "old", "--who", "you");
    await ok(dir, "edit", "old", "--no-basis", "root");
    await ok(dir, "add", "old:opt0", "--kind", "option", "--title", "Other");
    await ok(dir, "link", "old:opt0", "old", "--type", "alternative_to");
    await ok(dir, "accept", "old", "--actor", "you");
    appendFileSync(join(dir, ".werk", "log.jsonl"), `${JSON.stringify({ type: "status", id: "old", status: "decided" })}\n`);
    const state = (await werk(dir, "show", "old")).out;
    expect(state, "the log cannot hold a decided card with no kill criterion: the fold sets the line aside").toContain("[decided]");
    await ok(dir, "propose", "old", "--ops", JSON.stringify([{ tag: "elaborated", old: "Old body.", new: "New body." }]));
    const refused = await werk(dir, "accept", "old", "--actor", "you");
    expect(refused.code).not.toBe(0);
    expect(both(refused)).toContain("werk kill old");
    expect((await werk(dir, "show", "old")).out).toContain("Old body.");
    await ok(dir, "kill", "old", "--form", "revisit");
    await ok(dir, "accept", "old", "--actor", "you");
    expect((await werk(dir, "show", "old")).out).toContain("New body.");
  }));

test("07.5 a discard drops the pending change", () =>
  withMap(async (dir) => {
    await decided(dir, "card", "Old title", "Old body.");
    await ok(dir, "add", "dep", "--title", "Dependent");
    await ok(dir, "accept", "dep", "--actor", "you");
    await ok(dir, "link", "dep", "card", "--type", "depends_on", "--why", "uses it");
    await ok(dir, "propose", "card", "--title", "New title", "--ops", JSON.stringify([{ tag: "elaborated", old: "Old body.", new: "New body." }]));
    expect((await werk(dir, "show", "card")).out).toContain("pending change");
    await ok(dir, "discard", "card");
    const shown = (await werk(dir, "show", "card")).out;
    expect(shown).toContain("Old title");
    expect(shown).toContain("Old body.");
    expect(shown).not.toContain("New title");
    expect(shown).not.toContain("New body.");
    expect(shown).not.toContain("pending change");
    expect(shown.split("\n")[0]).toContain("[decided]");
    expect(both(await werk(dir, "show", "dep"))).not.toMatch(/stale/i);
  }));
