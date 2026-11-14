// Held-out tests of plan-stage/01: the cards flag of ticket check and ticket place.
import { describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const main = resolve(import.meta.dirname, "..", "server", "cli", "main.ts");
const base = process.env.WERK_BASE as string;

function project() {
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-"));
  cpSync(base, dir, { recursive: true });
  const folder = join(dir, "tickets");
  Bun.spawnSync(["mkdir", "-p", folder]);
  const run = (...argv: string[]) => {
    const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd: dir });
    return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
  };
  const ticket = (n: number, cites: string) =>
    writeFileSync(
      join(folder, `0${n}-t.md`),
      `title: T${n}\ncites: ${cites}\nblocked_by: \nstories: 5\ntouches: map view\n\n## What to build\n\nText.\n\n## Acceptance criteria\n\n- [ ] One.\n\n## Checks\n\n- \`make test\`\n`,
    );
  const sub = ["--spec", join(dir, "spec.md"), "--subtree", "plan"];
  const check = (...extra: string[]) => run("ticket", "check", folder, ...sub, ...extra);
  const place = (...extra: string[]) => run("ticket", "place", folder, ...sub, ...extra);
  return { dir, run, ticket, check, place };
}

describe("cards flag", () => {
  test("01.1 check with the cards flag reports only the listed uncited cards", () => {
    const p = project();
    p.ticket(1, "alpha");
    const r = p.check("--cards", "alpha,beta");
    expect(r.out).toContain("no ticket cites #beta");
    expect(r.out).not.toContain("gamma");
    expect(r.out).not.toContain("alpha");
    expect(r.code).toBe(1);
  });

  test("01.2 check without the flag reports the decided cards; a list of cited cards passes", () => {
    const p = project();
    p.ticket(1, "alpha");
    const r = p.check();
    expect(r.out).toContain("no ticket cites #beta");
    expect(r.out).toContain("no ticket cites #gamma");
    expect(r.out).not.toContain("alpha");
    expect(r.code).toBe(1);
    const r2 = p.check("--cards", "alpha");
    expect(r2.out).not.toContain("cards-cited");
    expect(r2.out).not.toContain("no ticket cites");
    expect(r2.code).toBe(0);
  });

  test("01.3 a ghost and an unknown card in the list are never reported", () => {
    const p = project();
    p.ticket(1, "plan, alpha, beta, gamma");
    const r = p.check("--cards", "alpha,maybe,ghost");
    expect(r.out).not.toContain("maybe");
    expect(r.out).not.toContain("ghost");
    expect(r.out).not.toContain("cards-cited");
    expect(r.code).toBe(0);
  });

  test("01.4 place with the cards flag places the tickets and exits by the given list", () => {
    const p = project();
    p.ticket(1, "alpha");
    const r = p.place("--cards", "alpha");
    expect(r.code).toBe(0);
    expect(p.run("ticket", "list").out).toContain("T1");
    const q = project();
    q.ticket(1, "alpha");
    const r2 = q.place("--cards", "alpha,beta");
    expect(r2.out).toContain("no ticket cites #beta");
    expect(r2.code).toBe(1);
    expect(q.run("ticket", "list").out).toContain("T1");
  });

  test("01.5 the help lines of ticket check and ticket place name the cards flag", () => {
    const p = project();
    const help = p.run("help").out.split("\n");
    for (const verb of ["ticket check", "ticket place"]) {
      const i = help.findIndex((l) => l.startsWith(`werk ${verb}`) || l.includes(` ${verb} `));
      expect(i).toBeGreaterThanOrEqual(0);
      expect(`${help[i]}\n${help[i + 1]}`).toContain("--cards");
    }
  });
});
