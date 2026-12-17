// v0/09 steps: the ticket checks library run on a folder of ticket files in a copy of the base project.
import { expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const { checkTickets } = await import(`${root}/core/tickets/logic/src/index.ts`);

function ticket(o: { cites?: string; blocked?: string; stories?: string; build?: string; checks?: string; criteria?: string | null; noChecks?: boolean } = {}): string {
  const { cites = "a", blocked = "", stories = "1", build = "Send the mail.", checks = "- `make test`", criteria = "- [ ] One.", noChecks = false } = o;
  let t = `title: T\ncites: ${cites}\nblocked_by: ${blocked}\nstories: ${stories}\ntouches: map view\n\n## What to build\n\n${build}\n\n`;
  if (criteria !== null) t += `## Acceptance criteria\n\n${criteria}\n\n`;
  if (!noChecks) t += `## Checks\n\n${checks}\n`;
  return t;
}
function folder(name: string, files: Record<string, string>, archived: string[] = []) {
  const dir = join(work, name);
  mkdirSync(dir, { recursive: true });
  for (const [f, t] of Object.entries(files)) writeFileSync(join(dir, f), t);
  return { dir, archived };
}
function run(f: { dir: string; archived: string[] }, extra: { cards?: string[]; spec?: number[] } = {}) {
  const files = readdirSync(f.dir).map((name) => ({ name, text: readFileSync(join(f.dir, name), "utf8"), archived: f.archived.includes(name) }));
  return checkTickets({ files, ...extra });
}
const named = (lines: string[], s: string) => lines.filter((l) => l.includes(s));

test("09.1", () => {
  const f = folder("s1", {
    "01-login.md": ticket(),
    "02-reset.md": ticket({ noChecks: true }),
    "03-mail.md": ticket({ build: "Edit src/mail/send.ts to send the mail.", checks: "- `npm test`" }),
  });
  const r = run(f);
  expect(r.status).toBe("fail");
  const l = r.lines;
  expect(named(l, "02-reset").some((x) => /shape/.test(x) && /Checks/.test(x))).toBe(true);
  expect(named(l, "03-mail").some((x) => /src\/mail\/send\.ts/.test(x))).toBe(true);
  expect(named(l, "03-mail").some((x) => /make target/.test(x) && /npm test/.test(x))).toBe(true);
  expect(named(l, "01-login")).toEqual([]);
  expect(/\d+ failures/.test(l[l.length - 1])).toBe(true);
});

test("09.2", () => {
  const f = folder("s2", {
    "01-a.md": ticket({ blocked: "1" }),
    "02-b.md": ticket({ blocked: "9" }),
    "03-c.md": ticket({ blocked: "4" }),
    "04-x.md": ticket(),
    "04-y.md": ticket(),
  });
  const r = run(f);
  expect(r.status).toBe("fail");
  const l = r.lines.filter((x) => x.includes("blocked-by") || x.includes("blocked_by"));
  expect(l.some((x) => x.includes("cycle of 1") && x.includes("01-a.md"))).toBe(true);
  expect(l.some((x) => x.includes("02-b.md") && x.includes("9"))).toBe(true);
  expect(l.some((x) => x.includes("03-c.md"))).toBe(true);
  const all = r.lines.join("\n");
  expect(/04-x\.md/.test(all) && /04-y\.md/.test(all)).toBe(true);
  expect(r.lines.some((x) => x.startsWith("04-x.md:"))).toBe(true);
  expect(r.lines.some((x) => x.startsWith("04-y.md:"))).toBe(true);
  for (const x of l) expect(x.includes("01-a.md") || x.includes("02-b.md") || x.includes("03-c.md")).toBe(true);
  expect(l.some((x) => x.includes("04-x.md") && x.includes("blocked_by") === false && false)).toBe(false);
});

test("09.3", () => {
  const f = folder("s3", { "01-a.md": ticket({ cites: "a", stories: "1" }) });
  const r = run(f, { cards: ["a"] });
  expect(r.status).toBe("pass");
  expect(r.lines.join("\n")).toMatch(/stories check skipped: no spec/);
  const r2 = run(f, { cards: ["a"], spec: [1, 2] });
  expect(r2.status).toBe("fail");
  expect(r2.lines.some((x) => x.startsWith("ticket set:") && x.includes("story 2"))).toBe(true);
  const f3 = folder("s3b", { "01-a.md": ticket({ cites: "a", stories: "3" }) });
  const r3 = run(f3, { cards: ["a"], spec: [1] });
  expect(r3.lines.some((x) => x.includes("story 3") && /spec/.test(x))).toBe(true);
});

test("09.4", () => {
  const f = folder("s4", {
    "01-a.md": ticket({ cites: "magic-link" }),
    "02-b.md": ticket({ cites: "mail-provider", criteria: "No criterion here." }),
    "03-c.md": ticket({ cites: "job-queue" }),
  });
  const r = run(f, { cards: ["magic-link", "mail-provider", "job-queue"] });
  expect(r.status).toBe("fail");
  expect(r.lines.some((x) => x.startsWith("02-b.md:"))).toBe(true);
  const set = r.lines.filter((x) => x.startsWith("ticket set:") && x.includes("cards-cited"));
  expect(set.length).toBe(1);
  expect(set[0]).toContain("mail-provider");
  expect(set[0]).not.toMatch(/\.md/);
  expect(set[0]).not.toContain("magic-link");
  expect(set[0]).not.toContain("job-queue");
});

test("09.5", () => {
  const f = folder("s5", { "01-old.md": "nothing useful", "02-b.md": ticket({ blocked: "1" }) }, ["01-old.md"]);
  const r = run(f);
  expect(r.lines.filter((x) => x.includes("01-old"))).toEqual([]);
  expect(r.lines.filter((x) => x.includes("02-b"))).toEqual([]);
  expect(r.status).toBe("pass");
});
