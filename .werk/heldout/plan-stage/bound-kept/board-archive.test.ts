// Held-out tests of plan-stage/03: archive actor and reason in the list, restore rules.
import { describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const main = resolve(import.meta.dirname, "..", "server", "cli", "main.ts");
const base = process.env.WERK_BASE as string;

function project(tickets: number[]) {
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-"));
  cpSync(base, dir, { recursive: true });
  const log = join(dir, ".werk", "board.jsonl");
  writeFileSync(
    log,
    `${tickets.map((n) => JSON.stringify({ type: "ticket_planned", id: `s/${n}`, title: `Ticket ${n}` })).join("\n")}\n`,
  );
  const run = (...argv: string[]) => {
    const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd: dir });
    return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
  };
  const lines = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).length : 0);
  const lineOf = (n: number) => run("ticket", "list").out.split("\n").find((l) => l.startsWith(`s/${n} `)) ?? "";
  return { run, lines, lineOf };
}

describe("archive and restore", () => {
  test("03.1 the list shows the actor and reason of the latest archive", () => {
    const p = project([3]);
    expect(p.run("ticket", "archive", "s/3", "--reason", "the spec no longer needs it", "--actor", "you").code).toBe(0);
    expect(p.lineOf(3)).toContain("archived by you: the spec no longer needs it");
    expect(p.run("ticket", "restore", "s/3", "--reason", "back").code).toBe(0);
    expect(p.run("ticket", "archive", "s/3", "--reason", "replaced by ticket 5", "--actor", "agent").code).toBe(0);
    const line = p.lineOf(3);
    expect(line).toContain("archived by agent: replaced by ticket 5");
    expect(line).not.toContain("the spec no longer needs it");
    expect(line).not.toContain("archived by you");
  });

  test("03.2 a restore puts blocked and ready tickets back", () => {
    const p = project([2, 4]);
    expect(p.run("ticket", "move", "s/2", "--to", "blocked", "--reason", "waits on ticket 1").code).toBe(0);
    expect(p.run("ticket", "archive", "s/2", "--reason", "x", "--actor", "you").code).toBe(0);
    expect(p.run("ticket", "archive", "s/4", "--reason", "x", "--actor", "you").code).toBe(0);
    expect(p.run("ticket", "restore", "s/2", "--reason", "back").code).toBe(0);
    expect(p.run("ticket", "restore", "s/4", "--reason", "back").code).toBe(0);
    expect(p.lineOf(2)).toMatch(/^s\/2 +blocked +waits on ticket 1/);
    expect(p.lineOf(4)).toMatch(/^s\/4 +ready/);
    expect(p.run("ticket", "list").out).not.toContain("archived by");
  });

  test("03.4 a restore of a ticket that is not archived is refused", () => {
    const p = project([7]);
    const before = p.lines();
    const r = p.run("ticket", "restore", "s/7", "--reason", "back");
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toMatch(/s\/7 is not archived/);
    expect(p.lines()).toBe(before);
    expect(p.lineOf(7)).toMatch(/^s\/7 +ready/);
  });

  test("03.5 a restore of a number the board does not hold is refused", () => {
    const p = project([1, 2, 3]);
    const before = p.lines();
    const r = p.run("ticket", "restore", "s/99", "--reason", "back");
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toMatch(/s\/99/);
    expect(r.err + r.out).toMatch(/no ticket/);
    expect(p.lines()).toBe(before);
  });
});
