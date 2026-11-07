import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOCK_FILE, LockHeld, parseHolder, takeLock } from "./lock";

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "werk-lock-"));
  path = join(dir, LOCK_FILE);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("the project lock", () => {
  test("a free project is taken, holds the process id, then the port, and goes on release", async () => {
    const lock = await takeLock(dir);
    expect(parseHolder(readFileSync(path, "utf8"))).toEqual({ pid: process.pid });
    lock.setPort(4321);
    expect(parseHolder(readFileSync(path, "utf8"))).toEqual({ pid: process.pid, port: 4321 });
    lock.release();
    expect(existsSync(path)).toBe(false);
  });

  test("a dead holder's lock is taken over at once", async () => {
    writeFileSync(path, JSON.stringify({ pid: 999999, port: 1 }));
    const lock = await takeLock(dir, { alive: () => false, waitMs: 0 });
    expect(parseHolder(readFileSync(path, "utf8"))?.pid).toBe(process.pid);
    lock.release();
  });

  test("a live holder is refused after the wait, with its port and process id", async () => {
    writeFileSync(path, JSON.stringify({ pid: 4242, port: 4000 }));
    const started = Date.now();
    const error = await takeLock(dir, { alive: () => true, waitMs: 300 }).catch((e) => e);
    expect(error).toBeInstanceOf(LockHeld);
    expect(error.message).toContain("4000");
    expect(error.message).toContain("4242");
    expect(Date.now() - started).toBeGreaterThanOrEqual(250);
    expect(existsSync(path)).toBe(true);
  });

  test("a live holder that stops during the wait hands the project over", async () => {
    writeFileSync(path, JSON.stringify({ pid: 4242 }));
    setTimeout(() => rmSync(path), 150);
    const lock = await takeLock(dir, { alive: () => true, waitMs: 2000 });
    lock.release();
  });

  test("an unparseable lock counts as held during the wait and stale after it", async () => {
    writeFileSync(path, "not json");
    const started = Date.now();
    const lock = await takeLock(dir, { alive: () => true, waitMs: 300 });
    expect(Date.now() - started).toBeGreaterThanOrEqual(250);
    expect(parseHolder(readFileSync(path, "utf8"))?.pid).toBe(process.pid);
    lock.release();
  });

  test("a release never removes the lock of another holder", async () => {
    const lock = await takeLock(dir);
    writeFileSync(path, JSON.stringify({ pid: 1 }));
    lock.release();
    expect(existsSync(path)).toBe(true);
  });

  test("of two starts at the same moment exactly one wins", async () => {
    const results = await Promise.all([
      takeLock(dir, { waitMs: 0 }).catch((e) => e),
      takeLock(dir, { waitMs: 0 }).catch((e) => e),
    ]);
    expect(results.filter((r) => r instanceof LockHeld)).toHaveLength(1);
  });
});
