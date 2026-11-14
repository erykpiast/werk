// Held-out tests of plan-stage/13: a second plan extends open tickets in place, archives dropped ones and numbers new ones, at the command line with the scripted fake agent.
import { afterAll, describe, expect, test } from "bun:test";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const main = join(root, "server", "cli", "main.ts");
const fakeDir = join(root, "test", "fake-bin");
const base = process.env.WERK_BASE as string;

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const result = {
  type: "result",
  total_cost_usd: 0.1,
  usage: { input_tokens: 1, output_tokens: 1 },
};
const SPEC = "## User stories\n\n1. As a person, I want to pay\n";
const edit = (path: string, content: string) => ({ edit: { path, content } });
const CITES = ["billing", "bill-form"];

function ticket(o: {
  title: string;
  cites?: string[];
  blockedBy?: string;
  criteria?: boolean;
}): string {
  return [
    `title: ${o.title}`,
    `cites: ${(o.cites ?? CITES).join(", ")}`,
    `blocked_by: ${o.blockedBy ?? ""}`,
    "stories: 1",
    "touches: billing",
    "",
    "## What to build",
    "",
    `Build the part that the title ${o.title} names.`,
    "",
    "## Acceptance criteria",
    "",
    o.criteria === false ? "Nothing is listed here." : "- The part works for a person.",
    "",
    "## Checks",
    "",
    "- make test",
    "",
  ].join("\n");
}

/** One spec writer reply and one ticket writer reply. */
function script(files: Record<string, string>, dropped: unknown[] = []) {
  return {
    roles: {
      "spec-writer": {
        replies: [[edit("spec.md", SPEC), edit("answers.json", "[]"), { event: result }]],
      },
      "ticket-writer": {
        replies: [
          [
            ...Object.entries(files).map(([name, text]) => edit(`tickets/${name}`, text)),
            edit("answers.json", "[]"),
            edit("dropped.json", JSON.stringify(dropped)),
            { event: result },
          ],
        ],
      },
    },
  };
}

function project() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-")));
  dirs.push(dir);
  cpSync(base, dir, { recursive: true });
  const home = mkdtempSync(join(tmpdir(), "werk-heldout-home-"));
  dirs.push(home);
  let scriptPath = "";
  let n = 0;
  const mapDir = join(dir, ".werk");
  const envOf = () => {
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (
        v !== undefined &&
        !k.startsWith("WERK_AGENT") &&
        !k.startsWith("CLAUDE") &&
        !k.startsWith("ANTHROPIC_")
      ) {
        env[k] = v;
      }
    }
    env.HOME = home;
    env.PATH = [fakeDir, ...(env.PATH ?? "").split(delimiter).filter((d) => d !== fakeDir)].join(
      delimiter,
    );
    env.WERK_AGENT_SCRIPT = scriptPath;
    return env;
  };
  const run = (argv: string[]) => {
    const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd: dir, env: envOf() });
    return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
  };
  const ok = (...argv: string[]) => {
    const r = run(argv);
    if (r.code !== 0) throw new Error(`werk ${argv.join(" ")} failed: ${r.out}${r.err}`);
    return r.out;
  };
  const decide = (id: string, parent: string) => {
    ok("add", id, "--title", `Card ${id}`, "--why", "w", "--parent", parent, "--who", "me");
    ok("accept", id, "--actor", "you");
    ok("kill", id, "--form", "revisit");
    ok("status", id, "decided");
  };
  const play = (s: object) => {
    scriptPath = join(home, `script-${n++}.json`);
    writeFileSync(scriptPath, JSON.stringify(s));
  };
  const boardWrite = async (events: object[]) => {
    const { openBoard } = await import(resolve(root, "server/board/store"));
    (await openBoard(mapDir)).write(events);
  };
  const board = async () => {
    const { openBoard } = await import(resolve(root, "server/board/store"));
    return (await openBoard(mapDir)).read().board;
  };
  const folder = join(mapDir, "plans", "billing", "tickets");
  const files = () =>
    Object.fromEntries(
      readdirSync(folder)
        .sort()
        .map((f) => [f, readFileSync(join(folder, f), "utf8")]),
    );
  const lines = () =>
    ok("ticket", "list")
      .split("\n")
      .filter((l) => /^billing\/\d+ /.test(l));
  const line = (num: number) => lines().find((l) => l.startsWith(`billing/${num} `));
  const boardText = () =>
    existsSync(join(mapDir, "board.jsonl"))
      ? readFileSync(join(mapDir, "board.jsonl"), "utf8")
      : "";
  decide("billing", "what");
  decide("bill-form", "billing");
  return {
    dir,
    mapDir,
    run,
    ok,
    decide,
    play,
    boardWrite,
    board,
    files,
    lines,
    line,
    boardText,
    folder,
  };
}

/** Plans the given files once, with nothing dropped. */
function firstPlan(p: ReturnType<typeof project>, files: Record<string, string>) {
  p.play(script(files));
  const r = p.run(["plan", "billing"]);
  if (r.code !== 0) throw new Error(`first plan failed: ${r.out}${r.err}`);
}

const four = () => ({
  "1-a.md": ticket({ title: "Old one" }),
  "2-b.md": ticket({ title: "Old two" }),
  "3-c.md": ticket({ title: "Old three", blockedBy: "1" }),
  "4-d.md": ticket({ title: "Old four" }),
});

describe("plan extend", () => {
  test("13.1 a second plan keeps running work and extends open tickets in place", async () => {
    const p = project();
    firstPlan(p, four());
    await p.boardWrite([
      { type: "ticket_moved", id: "billing/1", to: "building", reason: "start", actor: "me" },
    ]);
    expect(p.line(1)).toMatch(/building/);
    expect(p.line(2)).toMatch(/ready/);
    expect(p.line(3)).toMatch(/blocked/);
    expect(p.line(4)).toMatch(/ready/);
    const old = p.files();

    p.play(
      script({
        "1-a.md": ticket({ title: "New one" }),
        "2-b.md": ticket({ title: "New two" }),
        "3-c.md": ticket({ title: "New three", blockedBy: "1" }),
        "4-d.md": ticket({ title: "New four", criteria: false }),
        "5-e.md": ticket({ title: "New five" }),
      }),
    );
    const r = p.run(["plan", "billing"]);
    const out = r.out + r.err;
    expect(out.split("\n").some((l) => l.includes("billing/1"))).toBe(true);
    const after = p.files();
    expect(after["1-a.md"]).toBe(old["1-a.md"]);
    expect(after["2-b.md"]).toContain("New two");
    expect(after["3-c.md"]).toContain("New three");
    expect(after["4-d.md"]).toBe(old["4-d.md"]);
    const list = p.lines();
    expect(p.line(2)).toMatch(/^billing\/2 {2}ready/);
    expect(p.line(2)).toContain("New two");
    expect(p.line(3)).toMatch(/^billing\/3 {2}blocked/);
    expect(p.line(3)).toContain("New three");
    expect(p.line(4)).toMatch(/^billing\/4 {2}ready/);
    expect(p.line(4)).toContain("Old four");
    expect(p.line(5)).toContain("New five");
    expect(list.length).toBe(5);
    expect(list.filter((l) => l.includes("New five")).length).toBe(1);
    expect(p.line(1)).toContain("Old one");
    expect(p.line(1)).toMatch(/building/);
  });

  test("13.2 a replan clears the mark of a changed cited card", async () => {
    const p = project();
    firstPlan(p, {
      "1-a.md": ticket({ title: "Old one" }),
      "2-b.md": ticket({ title: "Old two" }),
    });
    expect(p.line(2)).toMatch(/ready/);
    // The cited card changes: it is reopened and decided again.
    p.ok("reopen", "bill-form", "--reason", "invalidated");
    p.ok("kill", "bill-form", "--form", "revisit");
    p.ok("status", "bill-form", "decided");
    const { runTicketWatch } = await import(resolve(root, "server/ticket/watch"));
    await runTicketWatch(p.mapDir, (m: string) => {
      throw new Error(m);
    });
    const marked = (await p.board()).tickets.get("billing/2");
    expect(marked?.marked).toBeDefined();
    const columnBefore = marked?.column;
    const lineBefore = (p.line(2) as string).split(/\s+/)[1];

    p.play(
      script({
        "1-a.md": ticket({ title: "Newer one" }),
        "2-b.md": ticket({ title: "Newer two" }),
      }),
    );
    const r = p.run(["plan", "billing"]);
    expect(r.code).toBe(0);
    const after = (await p.board()).tickets.get("billing/2");
    expect(after?.marked).toBeUndefined();
    expect(after?.column).toBe(columnBefore);
    expect((p.line(2) as string).split(/\s+/)[1]).toBe(lineBefore);
    expect(p.line(2)).toContain("Newer two");
  });

  test("13.3 a plan archives a dropped open ticket and ignores other numbers", async () => {
    const p = project();
    firstPlan(p, {
      "1-a.md": ticket({ title: "Old one" }),
      "2-b.md": ticket({ title: "Old two" }),
      "3-c.md": ticket({ title: "Old three" }),
    });
    await p.boardWrite([
      { type: "ticket_moved", id: "billing/1", to: "building", reason: "start", actor: "me" },
      { type: "ticket_moved", id: "billing/1", to: "merging", reason: "built", actor: "me" },
      { type: "ticket_moved", id: "billing/1", to: "done", reason: "merged", actor: "me" },
      {
        type: "ticket_moved",
        id: "billing/3",
        to: "blocked",
        reason: "waits for a card",
        actor: "me",
      },
    ]);
    expect(p.line(1)).toMatch(/done/);
    expect(p.line(2)).toMatch(/ready/);
    expect(p.line(3)).toMatch(/blocked/);

    p.play(
      script({}, [
        { ticket: 1, reason: "reason one" },
        { ticket: 2, reason: "reason two" },
        { ticket: 9, reason: "reason nine" },
      ]),
    );
    const r = p.run(["plan", "billing"]);
    expect(r.code).toBe(0);
    expect(p.line(2)).toMatch(/archived by plan: reason two/);
    expect(p.line(1)).toMatch(/done/);
    expect(p.line(1)).not.toContain("archived");
    expect(p.line(9)).toBeUndefined();
    expect((await p.board()).tickets.has("billing/9")).toBe(false);
    expect(p.line(3)).toMatch(/blocked/);
    expect(p.line(3)).not.toContain("archived");
  });

  test("13.4 a new ticket takes the number after the highest when every earlier ticket is archived", () => {
    const p = project();
    firstPlan(p, four());
    for (const n of [1, 2, 3, 4]) p.ok("ticket", "archive", `billing/${n}`, "--reason", "gone");
    expect(p.lines().every((l) => l.includes("archived"))).toBe(true);

    p.play(
      script({
        "5-x.md": ticket({ title: "Fresh five" }),
        "6-y.md": ticket({ title: "Fresh six" }),
      }),
    );
    const r = p.run(["plan", "billing"]);
    expect(r.code).toBe(0);
    expect(p.line(5)).toContain("Fresh five");
    expect(p.line(6)).toContain("Fresh six");
    expect(p.line(5)).not.toContain("archived");
    expect(p.line(6)).not.toContain("archived");
    for (const n of [1, 2, 3, 4]) {
      expect(p.line(n)).toContain("archived");
      expect(p.line(n)).toContain("Old");
    }
    expect(p.lines().length).toBe(6);
  });

  test("13.5 a plan command that the product does not have shows an error and changes nothing", () => {
    const p = project();
    firstPlan(p, four());
    const files = p.files();
    const board = p.boardText();
    const list = p.lines();
    const spec = readFileSync(join(p.mapDir, "plans", "billing", "spec.md"), "utf8");
    p.play(script({ "1-a.md": ticket({ title: "Never" }) }));
    const r = p.run(["plan", "billing", "extend"]);
    expect(r.code).not.toBe(0);
    expect((r.out + r.err).toLowerCase()).toMatch(/unknown|not known|no such|not a|unexpected/);
    expect(r.out + r.err).toContain("extend");
    expect(p.files()).toEqual(files);
    expect(p.boardText()).toBe(board);
    expect(p.lines()).toEqual(list);
    expect(readFileSync(join(p.mapDir, "plans", "billing", "spec.md"), "utf8")).toBe(spec);
  });
});
