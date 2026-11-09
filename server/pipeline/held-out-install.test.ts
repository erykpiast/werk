// The named behaviours of the held-out install. See #val-heldout-install.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureInstalled, type InstallExec } from "./held-out-install";

let dir: string;
const tree = (name: string, lock = true) => {
  const path = join(dir, name);
  Bun.spawnSync(["mkdir", "-p", path]);
  writeFileSync(join(path, "package.json"), '{"name":"x"}\n');
  if (lock) writeFileSync(join(path, "bun.lock"), "lock\n");
  return path;
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "werk-install-test-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("a tree with no manifest needs no install", async () => {
  const bare = join(dir, "bare");
  Bun.spawnSync(["mkdir", bare]);
  let calls = 0;
  const exec: InstallExec = async () => {
    calls += 1;
    return { ok: true };
  };
  expect(await ensureInstalled(bare, join(dir, "store"), exec)).toEqual({ ok: true });
  expect(calls).toBe(0);
});

test("two runs that start together share one install, then a later run finds it done", async () => {
  const store = join(dir, "store");
  const frozen: boolean[] = [];
  const exec: InstallExec = async (_cwd, f) => {
    frozen.push(f);
    await Bun.sleep(50);
    return { ok: true };
  };
  const a = tree("a");
  const b = tree("b");
  await Promise.all([ensureInstalled(a, store, exec), ensureInstalled(b, store, exec)]);
  expect(frozen).toEqual([true]);
  expect(lstatSync(join(a, "node_modules")).isSymbolicLink()).toBe(true);
  expect(lstatSync(join(b, "node_modules")).isSymbolicLink()).toBe(true);
  await ensureInstalled(tree("c"), store, exec);
  expect(frozen).toEqual([true]);
});

test("a tree that has its dependencies already is left alone", async () => {
  const have = tree("have");
  Bun.spawnSync(["mkdir", join(have, "node_modules")]);
  let calls = 0;
  await ensureInstalled(have, join(dir, "store"), async () => {
    calls += 1;
    return { ok: true };
  });
  expect(calls).toBe(0);
});

test("a failed install reports its output and is tried again by the next run", async () => {
  const store = join(dir, "store");
  const a = tree("a", false);
  const failing: InstallExec = async (_cwd, f) => {
    expect(f).toBe(false);
    return { ok: false, output: "no network" };
  };
  expect(await ensureInstalled(a, store, failing)).toEqual({ ok: false, output: "no network" });
  expect(existsSync(join(a, "node_modules"))).toBe(false);
  expect(await ensureInstalled(a, store, async () => ({ ok: true }))).toEqual({ ok: true });
});
