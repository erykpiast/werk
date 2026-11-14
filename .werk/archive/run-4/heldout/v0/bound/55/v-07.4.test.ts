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

