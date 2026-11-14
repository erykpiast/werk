import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openBoard } from "../server/board/store";

setDefaultTimeout(120000);
const base = process.env.WERK_BASE as string;
const main = join(import.meta.dirname, "..", "server", "cli", "main.ts");

function copyBase(): string {
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-tp-"));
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
const ticket = (title: string, o: { cites?: string; blocked?: string; extra?: string } = {}) =>
  `title: ${title}
cites: ${o.cites ?? "sub"}
blocked_by: ${o.blocked ?? ""}
stories: 5
touches: map view

## What to build

Text.${o.extra ?? ""}

## Acceptance criteria

- [ ] One.

## Checks

- \`make test\`
`;
function project(extraCards: string[] = [], retitled = false, open = false) {
  const dir = copyBase();
  if (open) {
    // An open card takes a retitle after tickets cite it.
    must(dir, "add", "sub", "--title", "Sub", "--why", "w", "--parent", "what", "--who", "me");
    must(dir, "accept", "sub", "--actor", "you");
  } else if (retitled) {
    // The card stays open, so no counting change follows the retitle.
    must(dir, "add", "sub", "--title", "Sub", "--why", "w", "--parent", "what", "--who", "me");
    must(dir, "accept", "sub", "--actor", "you");
    must(dir, "retitle", "sub", "Sub renamed");
    must(dir, "say", "sub", "a note after the retitle");
  } else decided(dir, "sub", "what");
  for (const c of extraCards) decided(dir, c, "sub");
  const folder = join(dir, "tickets");
  mkdirSync(folder);
  const spec = join(dir, "spec.md");
  writeFileSync(spec, "# Spec\n\n## User stories\n\n5. As an agent\n");
  return {
    dir,
    put: (name: string, text: string) => writeFileSync(join(folder, name), text),
    place: () => werk(dir, "ticket", "place", folder, "--spec", spec, "--subtree", "sub"),
    list: () => werk(dir, "ticket", "list").out,
    events: () =>
      readFileSync(join(dir, ".werk", "board.jsonl"), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as Record<string, any>),
    logLines: () => readFileSync(join(dir, ".werk", "log.jsonl"), "utf8").split("\n").filter(Boolean).length,
    emit: async (...events: Record<string, unknown>[]) => {
      const store = await openBoard(join(dir, ".werk"));
      store.write(events);
    },
  };
}
const lastPlanned = (p: ReturnType<typeof project>, id: string) =>
  p.events().filter((e) => e.type === "ticket_planned" && e.id === id).at(-1) as Record<string, any>;
/** The 1-based log line of the first retitle event. */
const retitleLine = (dir: string) =>
  readFileSync(join(dir, ".werk", "log.jsonl"), "utf8")
    .split("\n")
    .findIndex((l) => l.includes('"retitled"')) + 1;
const clean = (dir: string) => rmSync(dir, { recursive: true, force: true });

describe("05 ticket place", () => {
  test("05.1 three tickets are placed with the cited card versions", () => {
    const p = project([], true);
    try {
      const atRetitle = retitleLine(p.dir);
      // "never" is a card that the log holds no change of.
      p.put("01-a.md", ticket("A", { cites: "sub, never" }));
      p.put("02-b.md", ticket("B"));
      p.put("03-c.md", ticket("C"));
      const r = p.place();
      expect(r.out + r.err).not.toMatch(/off the board/);
      expect(r.code).toBe(0);
      const list = p.list();
      expect(list).toMatch(/sub\/1\s+ready/);
      expect(list).toMatch(/sub\/2\s+ready/);
      expect(list).toMatch(/sub\/3\s+ready/);
      const planned = lastPlanned(p, "sub/1");
      expect(planned.cards.sub).toBe(atRetitle);
      expect(planned.cards.never).toBe(0);
    } finally {
      clean(p.dir);
    }
  });

  test("05.2 a path keeps a ticket off, a missing blocker blocks only its ticket", () => {
    const p = project();
    try {
      p.put("01-a.md", ticket("A", { extra: " See server/map/fold.ts." }));
      p.put("02-b.md", ticket("B", { blocked: "9" }));
      p.put("03-c.md", ticket("C"));
      p.put("04-d.md", ticket("D"));
      const r = p.place();
      expect(r.code).toBe(1);
      expect(r.out).toMatch(/01-a\.md: no-paths: What to build/);
      const list = p.list();
      expect(list).not.toContain("sub/1 ");
      expect(list).toMatch(/sub\/2\s+blocked\s+blocked-by: blocked_by: blocker 9/);
      expect(list).toMatch(/sub\/3\s+ready/);
      expect(list).toMatch(/sub\/4\s+ready/);
    } finally {
      clean(p.dir);
    }
  });

  test("05.3 a waiting ticket is blocked and an uncited card blocks nothing", () => {
    const p = project(["extra"]);
    try {
      p.put("01-a.md", ticket("A"));
      p.put("02-b.md", ticket("B", { blocked: "1" }));
      const r = p.place();
      expect(r.code).toBe(1);
      expect(r.out).toMatch(/cards-cited.*#extra/);
      const list = p.list();
      expect(list).toMatch(/sub\/1\s+ready/);
      expect(list).toMatch(/sub\/2\s+blocked\s+waits on sub\/1/);
      expect(list).not.toContain("cards-cited");
      expect(list).not.toContain("extra");
    } finally {
      clean(p.dir);
    }
  });

  test("05.4 placing again rewrites open tickets and leaves the rest", async () => {
    const p = project();
    try {
      p.put("01-a.md", ticket("A"));
      p.put("02-b.md", ticket("B", { blocked: "1" }));
      p.put("03-c.md", ticket("C"));
      p.put("04-d.md", ticket("D"));
      expect(p.place().code).toBe(0);
      await p.emit({ type: "ticket_moved", id: "sub/3", to: "building", reason: "r", actor: "agent" });
      for (const to of ["building", "merging", "done"]) {
        await p.emit({ type: "ticket_moved", id: "sub/4", to, reason: "r", actor: "agent" });
      }
      const before = p.list();
      expect(before).toMatch(/sub\/3\s+building/);
      expect(before).toMatch(/sub\/4\s+done/);
      p.put("01-a.md", ticket("A new"));
      p.put("02-b.md", ticket("B", { blocked: "1, 3" }));
      p.put("03-c.md", ticket("C new"));
      p.put("05-e.md", ticket("E"));
      const r = p.place();
      expect(r.code).toBe(0);
      expect(r.out).toMatch(/left sub\/3 as it is/);
      expect(r.out).toMatch(/left sub\/4 as it is/);
      const list = p.list();
      expect(list).toMatch(/sub\/1\s+ready\s+A new/);
      expect(list).toMatch(/sub\/2\s+blocked/);
      expect(lastPlanned(p, "sub/2").blocked_by).toEqual(["sub/1", "sub/3"]);
      expect(list).toMatch(/^sub\/3\s+building\s+(r\s+)?C$/m);
      expect(list).not.toContain("C new");
      expect(list).toMatch(/sub\/4\s+done\s+(r\s+)?D/);
      expect(list).toMatch(/sub\/5\s+ready\s+E/);
      expect(list.trim().split("\n").length).toBe(5);
    } finally {
      clean(p.dir);
    }
  });

  test("05.5 a retitle changes the cited version and a note does not", () => {
    const p = project([], false, true);
    try {
      p.put("01-a.md", ticket("A"));
      expect(p.place().code).toBe(0);
      const first = lastPlanned(p, "sub/1").cards.sub;
      must(p.dir, "say", "sub", "just a note");
      expect(p.place().code).toBe(0);
      expect(lastPlanned(p, "sub/1").cards.sub).toBe(first);
      must(p.dir, "retitle", "sub", "Sub renamed");
      const atRetitle = p.logLines();
      expect(p.place().code).toBe(0);
      expect(lastPlanned(p, "sub/1").cards.sub).toBe(atRetitle);
      expect(atRetitle).not.toBe(first);
      const lines = p.list().trim().split("\n");
      expect(lines.length).toBe(1);
      expect(lines[0]).toMatch(/^sub\/1\s+ready/);
    } finally {
      clean(p.dir);
    }
  });
});
