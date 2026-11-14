// Held-out tests of plan-stage/08: a replan puts back, keeps, renumbers and reports, at the command line with the scripted fake agent.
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


const three = () => ({
  "1-a.md": ticket({ title: "Old one" }),
  "2-b.md": ticket({ title: "Old two" }),
});
const move = (n: number, ...to: string[]) =>
  to.map((t) => ({ type: "ticket_moved", id: `billing/${n}`, to: t, reason: "r", actor: "me" }));

describe("plan replan", () => {
  test("08.1 a building and a done ticket are put back and reported", async () => {
    const p = project();
    firstPlan(p, three());
    await p.boardWrite([...move(1, "building"), ...move(2, "building", "merging", "done")]);
    expect(p.line(1)).toMatch(/building/);
    expect(p.line(2)).toMatch(/done/);
    const old = p.files();
    const s = script({ "1-a.md": ticket({ title: "Changed one" }) }) as any;
    s.roles["ticket-writer"].replies[0].unshift({ run: { command: "rm tickets/2-b.md" } });
    p.play(s);
    const r = p.run(["plan", "billing"]);
    expect(r.code).toBe(0);
    const after = p.files();
    expect(after["1-a.md"]).toBe(old["1-a.md"]);
    expect(after["2-b.md"]).toBe(old["2-b.md"]);
    const out = r.out + r.err;
    expect(out).toMatch(/put back billing\/1/);
    expect(out).toMatch(/put back billing\/2/);
  });

  test("08.2 a rewrite of an open ticket stays only when its checks pass", () => {
    const p = project();
    firstPlan(p, {
      "3-c.md": ticket({ title: "Old three" }),
      "4-d.md": ticket({ title: "Old four" }),
    });
    expect(p.line(3)).toMatch(/ready/);
    expect(p.line(4)).toMatch(/ready/);
    const old = p.files();
    p.play(
      script({
        "3-c.md": ticket({ title: "New three" }),
        "4-d.md": ticket({ title: "New four", criteria: false }),
      }),
    );
    const r = p.run(["plan", "billing"]);
    expect(r.code).toBe(0);
    const after = p.files();
    expect(after["3-c.md"]).toContain("New three");
    expect(after["3-c.md"]).not.toBe(old["3-c.md"]);
    expect(after["4-d.md"]).toBe(old["4-d.md"]);
    expect(p.line(3)).toContain("New three");
    expect(p.line(4)).toContain("Old four");
    expect(r.out + r.err).toMatch(/kept the old text of billing\/4/);
  });

  test("08.3 a new ticket skips an archived number and its blocker follows", async () => {
    const p = project();
    firstPlan(p, four());
    p.ok("ticket", "archive", "billing/3", "--reason", "gone");
    const old = p.files();
    p.play(
      script({
        "3-new.md": ticket({ title: "Fresh three" }),
        "6-new.md": ticket({ title: "Fresh six", blockedBy: "3" }),
      }),
    );
    const r = p.run(["plan", "billing"]);
    expect(r.code).toBe(0);
    expect(p.line(5)).toContain("Fresh three");
    expect(p.line(3)).not.toContain("Fresh");
    expect(p.line(3)).toContain("archived");
    const tickets = (await p.board()).tickets;
    const six = [...tickets.values()].find((t: any) => t.title.includes("Fresh six")) as any;
    expect(six.blockedBy).toEqual(["billing/5"]);
    const after = p.files();
    expect(after["3-c.md"]).toBe(old["3-c.md"]);
    expect(r.out + r.err).toMatch(/3-new\.md to 5-new\.md/);
  });

  test("08.4 a follow-up ticket keeps its number and file through a replan", async () => {
    const p = project();
    firstPlan(p, three());
    const followText = ticket({ title: "Follow up", blockedBy: "2" });
    writeFileSync(join(p.folder, "3-follow-up.md"), followText);
    await p.boardWrite([
      {
        type: "ticket_planned",
        id: "billing/3",
        title: "Follow up",
        blocked_by: ["billing/2"],
        cards: {},
        source: "billing/2",
        actor: "me",
      },
    ]);
    expect(p.line(3)).toContain("Follow up");
    p.play(script({ "3-new.md": ticket({ title: "Brand new" }) }));
    const r = p.run(["plan", "billing"]);
    expect(r.code).toBe(0);
    const after = p.files();
    expect(after["3-follow-up.md"]).toBe(followText);
    expect(p.line(3)).toContain("Follow up");
    expect(p.line(4)).toContain("Brand new");
    expect(p.lines().length).toBe(4);
  });
});
