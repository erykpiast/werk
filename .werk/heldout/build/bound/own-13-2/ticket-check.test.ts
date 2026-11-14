import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const base = process.env.WERK_BASE as string;
const main = join(import.meta.dirname, "..", "server", "cli", "main.ts");

function copyBase(): string {
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-tk-"));
  cpSync(base, dir, { recursive: true });
  return dir;
}
const werk = (cwd: string, ...argv: string[]) => {
  const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};
const must = (cwd: string, ...argv: string[]) => {
  const r = werk(cwd, ...argv);
  if (r.code !== 0) throw new Error(`werk ${argv.join(" ")}: ${r.out}${r.err}`);
};
function decided(dir: string, id: string, parent: string) {
  must(dir, "add", id, "--title", id, "--why", "w", "--parent", parent, "--who", "me");
  must(dir, "accept", id, "--actor", "you");
  must(dir, "kill", id, "--form", "revisit");
  must(dir, "status", id, "decided");
}
const ticket = (o: { cites?: string; blocked?: string; stories?: string; extra?: string; touches?: boolean }) =>
  `title: T
cites: ${o.cites ?? ""}
blocked_by: ${o.blocked ?? ""}
stories: ${o.stories ?? ""}
${o.touches === false ? "" : "touches: map view\n"}
## What to build

Text.${o.extra ?? ""}

## Acceptance criteria

- [ ] One.

## Checks

- \`make test\`
`;
function project(cards: string[], ghost = true) {
  const dir = copyBase();
  // The subtree root is alpha; every other decided card and the ghost sit under it.
  for (const c of cards) decided(dir, c, c === "alpha" ? "what" : "alpha");
  if (ghost) must(dir, "add", "gone", "--title", "Gone", "--why", "w", "--parent", "alpha", "--who", "me");
  const folder = join(dir, "tickets");
  mkdirSync(folder);
  const spec = join(dir, "spec.md");
  writeFileSync(spec, "# Spec\n\n## User stories\n\n1. As an agent\n2. As an agent too\n");
  const put = (name: string, text: string) => writeFileSync(join(folder, name), text);
  const check = () => werk(dir, "ticket", "check", folder, "--spec", spec, "--subtree", "alpha");
  return { dir, put, check, folder, spec };
}
const clean = (dir: string) => rmSync(dir, { recursive: true, force: true });

describe("ticket check", () => {
  setDefaultTimeout(120000);
  test("03.1 a folder of valid tickets passes", () => {
    const p = project(["alpha", "beta"]);
    try {
      p.put("01-first.md", ticket({ cites: "alpha", stories: "1" }));
      p.put("02-second.md", ticket({ cites: "beta", blocked: "1", stories: "2" }));
      const r = p.check();
      expect(r.out + r.err).not.toMatch(/: (header|no-paths|set|blocked-by|cards-cited)/);
      expect(r.code).toBe(0);
    } finally {
      clean(p.dir);
    }
  });

  test("03.2 own-check failures name the ticket, the check and the field", () => {
    const p = project(["alpha"]);
    try {
      p.put("01-first.md", ticket({ cites: "alpha", stories: "1, 2" }));
      p.put("02-second.md", ticket({ extra: " See src/app/main.ts." }));
      p.put("03-third.md", ticket({ touches: false }));
      const r = p.check();
      const lines = r.out.split("\n").filter((l) => l.trim());
      expect(r.code).toBe(1);
      expect(lines.filter((l) => l.startsWith("02-second.md: no-paths: What to build"))).toHaveLength(1);
      expect(lines.filter((l) => l.startsWith("03-third.md: header: touches"))).toHaveLength(1);
      expect(lines.some((l) => l.includes("01-first"))).toBe(false);
    } finally {
      clean(p.dir);
    }
  });

  test("03.3 set checks name uncited cards and cycles, not ghosts or waiting tickets", () => {
    const p = project(["alpha", "beta"]);
    try {
      p.put("01-first.md", ticket({ cites: "alpha", blocked: "2", stories: "1" }));
      p.put("02-second.md", ticket({ cites: "alpha", blocked: "1", stories: "2" }));
      p.put("03-third.md", ticket({ cites: "alpha", blocked: "1" }));
      const r = p.check();
      const lines = r.out.split("\n").filter((l) => l.trim());
      expect(r.code).toBe(1);
      const cited = lines.filter((l) => l.includes("cards-cited"));
      expect(cited).toHaveLength(1);
      expect(cited[0]).toContain("beta");
      expect(r.out).not.toContain("gone");
      const cyc = lines.filter((l) => l.includes("blocked-by"));
      expect(cyc).toHaveLength(1);
      expect(cyc[0]).toContain("01-first");
      expect(cyc[0]).toContain("02-second");
      expect(lines.some((l) => l.includes("03-third"))).toBe(false);
    } finally {
      clean(p.dir);
    }
  });

  test("03.4 a missing folder is a broken call", () => {
    const p = project(["alpha"], false);
    try {
      const r = werk(p.dir, "ticket", "check", "no-such-tickets", "--spec", p.spec, "--subtree", "alpha");
      expect(r.err + r.out).toMatch(/no folder/);
      expect(r.code).toBe(2);
      expect(r.code).not.toBe(0);
      expect(r.code).not.toBe(1);
    } finally {
      clean(p.dir);
    }
  });

  test("03.5 a ticket subverb the product does not have is refused", () => {
    const p = project(["alpha"], false);
    try {
      p.put("01-first.md", ticket({ cites: "alpha", stories: "1, 2" }));
      const r = werk(p.dir, "ticket", "chek", p.folder, "--spec", p.spec, "--subtree", "alpha");
      expect(r.err + r.out).toMatch(/unknown/i);
      expect(r.out + r.err).not.toMatch(/tickets? pass/);
      expect(r.code).not.toBe(0);
    } finally {
      clean(p.dir);
    }
  });
});
