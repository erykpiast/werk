import { describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openBoard } from "../server/board/store";

const root = join(import.meta.dirname, "..");
const main = join(root, "server", "cli", "main.ts");
const base = process.env.WERK_HELDOUT_BASE as string;

function project() {
  const dir = mkdtempSync(join(tmpdir(), "werk-held-"));
  cpSync(base, dir, { recursive: true });
  const run = (...argv: string[]) => {
    const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd: dir });
    return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
  };
  const logPath = join(dir, ".werk", "board.jsonl");
  const log = () => {
    try {
      return readFileSync(logPath, "utf8");
    } catch {
      return "";
    }
  };
  const store = () => openBoard(join(dir, ".werk"));
  const plan = async (id: string, extra: object = {}) =>
    (await store()).write([{ type: "ticket_planned", id, title: `T ${id}`, ...extra }]);
  return { dir, run, log, store, plan, done: () => rmSync(dir, { recursive: true, force: true }) };
}

const ids = (out: string) =>
  out
    .trim()
    .split("\n")
    .map((l) => l.split("  ")[0]);

describe("held-out ui-board/01", () => {
  test("01.1 list with a run flag", async () => {
    const p = project();
    try {
      await p.plan("werk/1");
      await p.plan("werk/2");
      await p.plan("werk/3");
      await p.plan("werk/4");
      await p.plan("app/1");
      await p.plan("werk/5");
      expect(p.run("ticket", "move", "werk/2", "blocked", "--reason", "waits").code).toBe(0);
      (await p.store()).write([
        { type: "ticket_moved", id: "werk/3", to: "building", reason: "go" },
      ]);
      expect(p.run("ticket", "archive", "werk/4", "--reason", "x").code).toBe(0);
      const s = await p.store();
      s.write([
        { type: "run_started", run: "werk", subtree: "werk", pid: process.pid, stamp: { commit: "c" } },
        { type: "run_started", run: "app", subtree: "app", pid: process.pid, stamp: { commit: "c" } },
      ]);
      const one = p.run("ticket", "list", "--run", "werk");
      expect(one.code).toBe(0);
      // board order: ready, blocked, building ; archived last
      const cols = one.out.trim().split("\n").map((l) => l.split("  ").slice(0, 2).join(" "));
      expect(ids(one.out).every((i) => (i as string).startsWith("werk/"))).toBe(true);
      // board order: blocked, ready, building; plan order inside a column; archived last
      expect(ids(one.out)).toEqual(["werk/2", "werk/1", "werk/5", "werk/3", "werk/4"]);
      expect(cols[cols.length - 1]).toContain("werk/4");
      expect(one.out.trim().split("\n").at(-1)).toContain("archived");
      const all = p.run("ticket", "list");
      expect(all.code).toBe(0);
      const got = ids(all.out);
      expect(got).toContain("app/1");
      expect(got).toContain("werk/1");
      expect(got.at(-1)).toBe("werk/4");
      expect(all.out.trim().split("\n").at(-1)).toContain("archived");
    } finally {
      p.done();
    }
  });

  test("01.2 each write prints one line", async () => {
    const p = project();
    try {
      await p.plan("werk/4");
      const m = p.run("ticket", "move", "werk/4", "blocked", "--reason", "waits on API");
      expect(m.out.trim().split("\n")).toEqual(["werk/4 is in blocked"]);
      const a = p.run("ticket", "archive", "werk/4", "--reason", "spec dropped it");
      expect(a.out.trim().split("\n")).toEqual(["werk/4 archived from blocked"]);
      const r = p.run("ticket", "restore", "werk/4", "--reason", "needed again");
      expect(r.out.trim().split("\n")).toEqual(["werk/4 is in blocked"]);
      const lines = p.run("ticket", "list").out.trim().split("\n");
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain("werk/4  blocked");
      expect(lines[0]).not.toContain("archived");
    } finally {
      p.done();
    }
  });

  test("01.3 restore by number alone", async () => {
    const p = project();
    try {
      await p.plan("werk/4");
      await p.plan("app/7");
      p.run("ticket", "archive", "werk/4", "--reason", "x");
      p.run("ticket", "archive", "app/7", "--reason", "x");
      const r = p.run("ticket", "restore", "4", "--reason", "needed again");
      expect(r.code).toBe(0);
      expect(r.out.trim().split("\n")).toEqual(["werk/04 is in ready".replace("04", "4")]);
    } finally {
      p.done();
    }
  });

  test("01.4 restore by an ambiguous or unknown number", async () => {
    const p = project();
    try {
      await p.plan("werk/4");
      await p.plan("app/4");
      p.run("ticket", "archive", "werk/4", "--reason", "x");
      p.run("ticket", "archive", "app/4", "--reason", "x");
      const before = p.log();
      const two = p.run("ticket", "restore", "4", "--reason", "needed again");
      expect(two.code).not.toBe(0);
      expect(two.err).toContain("more than one archived ticket");
      expect(p.log()).toBe(before);
      expect(p.run("ticket", "list").out.match(/archived/g)).toHaveLength(2);
      const none = p.run("ticket", "restore", "9", "--reason", "needed again");
      expect(none.code).not.toBe(0);
      expect(none.err).toContain("no archived ticket ends in 9");
      expect(p.log()).toBe(before);
    } finally {
      p.done();
    }
  });
});

const ticket = (title: string, blocked = "", extra = "") => `title: ${title}
cites: werk
blocked_by: ${blocked}
stories: 5
touches: map view

## What to build

Text.${extra}

## Acceptance criteria

- [ ] One.

## Checks

- \`make test\`
`;

function writePlan(dir: string, files: Record<string, string>) {
  const plan = join(dir, ".werk", "plans", "werk");
  const folder = join(plan, "tickets");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(plan, "spec.md"), "# Spec\n\n## User stories\n\n5. As an agent\n");
  for (const [n, c] of Object.entries(files)) writeFileSync(join(folder, n), c);
  return { folder, spec: join(plan, "spec.md") };
}

describe("held-out ui-board/01 place and check", () => {
  test("01.5 place takes only a subtree id", async () => {
    const p = project();
    try {
      writePlan(p.dir, {
        "01-a.md": ticket("A"),
        "02-b.md": ticket("B", "1"),
        "03-c.md": ticket("C"),
      });
      const r = p.run("ticket", "place", "werk");
      expect(r.code).toBe(0);
      const list = p.run("ticket", "list").out;
      expect(list).toContain("werk/1  ready");
      expect(list).toContain("werk/2  blocked");
      expect(list).toContain("werk/3  ready");
      const again = p.run("ticket", "place", "werk");
      expect(again.code).toBe(0);
      expect(again.out).toContain("replanned werk/1 in ready");
      expect(again.out).toContain("replanned werk/2 in blocked");
      expect(p.run("ticket", "list").out).toBe(list);
      const before = p.log();
      const bad = p.run("ticket", "place", "nosuch");
      expect(bad.code).not.toBe(0);
      expect(bad.err).toMatch(/no folder .*plans\/nosuch\/tickets/);
      expect(p.log()).toBe(before);
      expect(p.run("ticket", "list").out).toBe(list);
    } finally {
      p.done();
    }
  });

  test("01.6 check with no spec skips the stories check", async () => {
    const p = project();
    try {
      const { folder } = writePlan(p.dir, { "01-a.md": ticket("A") });
      const r = p.run("ticket", "check", folder);
      expect(r.code).toBe(0);
      expect(r.out).toContain("stories check skipped");
    } finally {
      p.done();
    }
  });

  test("01.7 check names a failure and exits 1; a missing folder exits 2", async () => {
    const p = project();
    try {
      const { folder } = writePlan(p.dir, {
        "01-a.md": ticket("A").replace("- [ ] One.\n", ""),
      });
      const r = p.run("ticket", "check", folder);
      expect(r.code).toBe(1);
      expect(r.out).toMatch(/^01-a\.md: [a-z-]+: [^:]+: .+$/m);
      expect(r.out).toMatch(/01-a\.md: .*[Aa]cceptance/);
      expect(p.run("ticket", "check", join(p.dir, "nosuch")).code).toBe(2);
    } finally {
      p.done();
    }
  });
});
