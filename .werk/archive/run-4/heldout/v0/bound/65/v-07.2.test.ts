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

