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
