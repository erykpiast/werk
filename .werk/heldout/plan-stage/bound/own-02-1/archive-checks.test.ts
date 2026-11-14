// Held-out tests of plan-stage/02: an archived ticket stays in its folder and takes no part in place and check.
import { describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const main = resolve(import.meta.dirname, "..", "server", "cli", "main.ts");
const base = process.env.WERK_BASE as string;

type T = { n: number; cites: string; blocked?: string; stories?: string; title?: string };

function project(tickets: T[]) {
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-"));
  cpSync(base, dir, { recursive: true });
  const folder = join(dir, "tickets");
  mkdirSync(folder);
  writeFileSync(join(dir, "spec.md"), "# Spec\n\n## User stories\n\n1. As one\n2. As two\n");
  const file = (n: number) => join(folder, `0${n}-t.md`);
  const write = (t: T) =>
    writeFileSync(
      file(t.n),
      `title: ${t.title ?? `T${t.n}`}\ncites: ${t.cites}\nblocked_by: ${t.blocked ?? ""}\nstories: ${t.stories ?? String(t.n)}\ntouches: map view\n\n## What to build\n\nText.\n\n## Acceptance criteria\n\n- [ ] One.\n\n## Checks\n\n- \`make test\`\n`,
    );
  for (const t of tickets) write(t);
  const run = (...argv: string[]) => {
    const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd: dir });
    return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
  };
  const sub = ["--spec", join(dir, "spec.md"), "--subtree", "plan"];
  const check = (...extra: string[]) => run("ticket", "check", folder, ...sub, ...extra);
  const place = (...extra: string[]) => run("ticket", "place", folder, ...sub, ...extra);
  const log = join(dir, ".werk", "board.jsonl");
  const events = () =>
    readFileSync(log, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  const lineOf = (n: number) => run("ticket", "list").out.split("\n").find((l) => l.startsWith(`plan/${n} `)) ?? "";
  return { dir, run, check, place, write, file, events, lineOf };
}

describe("archived tickets in a folder", () => {
  test("02.1 placing again leaves an archived ticket alone", () => {
    const p = project([
      { n: 1, cites: "alpha" },
      { n: 2, cites: "beta" },
    ]);
    expect(p.place("--cards", "alpha,beta").code).toBe(0);
    expect(p.run("ticket", "archive", "plan/2", "--reason", "gone", "--actor", "you").code).toBe(0);
    const before = p.events().length;
    p.write({ n: 2, cites: "beta", title: "New title" });
    const r = p.place("--cards", "alpha");
    expect(r.out + r.err).not.toContain("plan/2");
    expect(r.out + r.err).not.toContain("0 2-t");
    expect(p.lineOf(2)).toContain("archived");
    expect(p.lineOf(2)).toContain("T2");
    expect(p.lineOf(2)).not.toContain("New title");
    const planned = p.events().filter((e) => e.type === "ticket_planned" && e.id === "plan/2");
    expect(planned.length).toBe(1);
    expect(planned[0].title).toBe("T2");
    expect(p.events().slice(before).some((e) => e.id === "plan/2")).toBe(false);
  });

  test("02.2 a card only an archived ticket cites is uncited", () => {
    const p = project([
      { n: 1, cites: "alpha" },
      { n: 2, cites: "beta" },
    ]);
    expect(p.place("--cards", "alpha,beta").code).toBe(0);
    expect(p.run("ticket", "archive", "plan/2", "--reason", "gone", "--actor", "you").code).toBe(0);
    const r = p.check("--cards", "alpha,beta");
    expect(r.code).toBe(1);
    expect(r.out).toContain("cards-cited");
    expect(r.out).toContain("no ticket cites #beta");
    expect(r.out).not.toContain("#alpha");
    expect(readFileSync(p.file(2), "utf8")).toContain("cites: beta");
  });

  test("02.3 a story only an archived ticket lists is not delivered", () => {
    const p = project([
      { n: 1, cites: "alpha" },
      { n: 2, cites: "beta" },
    ]);
    expect(p.place("--cards", "alpha,beta").code).toBe(0);
    expect(p.run("ticket", "archive", "plan/2", "--reason", "gone", "--actor", "you").code).toBe(0);
    const r = p.check("--cards", "alpha");
    expect(r.code).toBe(1);
    expect(r.out).toContain("stories-delivered");
    expect(r.out).toContain("no ticket delivers story 2");
    expect(r.out).not.toContain("story 1");
  });

  test("02.4 an archived blocker is still a known blocker", () => {
    const p = project([
      { n: 1, cites: "alpha", stories: "1" },
      { n: 2, cites: "beta", blocked: "1", stories: "2" },
    ]);
    expect(p.place("--cards", "alpha,beta").code).toBe(0);
    expect(p.run("ticket", "archive", "plan/1", "--reason", "gone", "--actor", "you").code).toBe(0);
    const r = p.check("--cards", "beta");
    expect(r.out).not.toContain("blocked-by");
    expect(r.out).not.toContain("no ticket 1");
    expect(r.out).not.toMatch(/unknown|missing/i);
    const q = p.place("--cards", "beta");
    expect(q.out + q.err).not.toContain("blocked-by");
    expect(p.lineOf(2)).not.toMatch(/^plan\/2 +blocked +blocked-by/);
    const moved = p.events().filter((e) => e.type === "ticket_moved" && e.id === "plan/2" && /blocked-by/.test(e.reason ?? ""));
    expect(moved.length).toBe(0);
  });

  test("02.5 a restored ticket takes part again", () => {
    const p = project([
      { n: 1, cites: "alpha", stories: "1" },
      { n: 2, cites: "beta", blocked: "1", stories: "2" },
    ]);
    expect(p.place("--cards", "alpha,beta").code).toBe(0);
    const column = p.lineOf(2).split(/\s+/)[1];
    expect(p.run("ticket", "archive", "plan/2", "--reason", "gone", "--actor", "you").code).toBe(0);
    expect(p.check("--cards", "alpha,beta").out).toContain("no ticket cites #beta");
    expect(p.run("ticket", "restore", "plan/2", "--reason", "back").code).toBe(0);
    const r = p.check("--cards", "alpha,beta");
    expect(r.out).not.toContain("no ticket cites #beta");
    expect(r.code).toBe(0);
    expect(p.lineOf(2).split(/\s+/)[1]).toBe(column);
    expect(p.lineOf(2)).not.toContain("archived");
  });
});
