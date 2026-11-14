// Held-out tests of plan-stage/12: the rewrite of a badly shaped or failing ticket set, at the command line with the scripted fake agent.
import { afterAll, describe, expect, test } from "bun:test";
import {
  cpSync,
  existsSync,
  readdirSync,
  mkdtempSync,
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
const SPEC = "## User stories\n\n1. As a person, I want to log in\n";
const edit = (path: string, content: string) => ({ edit: { path, content } });

type TicketOpts = { title: string; cites: string[]; blockedBy?: string; criteria?: boolean };
function ticket(o: TicketOpts): string {
  return [
    `title: ${o.title}`,
    `cites: ${o.cites.join(", ")}`,
    `blocked_by: ${o.blockedBy ?? ""}`,
    "stories: 1",
    "touches: auth",
    "",
    "## What to build",
    "",
    "Build the part that the title names.",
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

type Writers = { files: Record<string, string>; answers?: unknown[]; dropped?: unknown[] };
function script(w: Writers) {
  return {
    roles: {
      "spec-writer": {
        replies: [[edit("spec.md", SPEC), edit("answers.json", "[]"), { event: result }]],
      },
      "ticket-writer": {
        replies: [
          [
            ...Object.entries(w.files).map(([name, text]) => edit(`tickets/${name}`, text)),
            ...(w.answers === undefined ? [] : [edit("answers.json", JSON.stringify(w.answers))]),
            ...(w.dropped === undefined ? [] : [edit("dropped.json", JSON.stringify(w.dropped))]),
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
      )
        env[k] = v;
    }
    env.HOME = home;
    env.PATH = [fakeDir, ...(env.PATH ?? "").split(delimiter).filter((d) => d !== fakeDir)].join(
      delimiter,
    );
    env.WERK_AGENT_SCRIPT = scriptPath;
    return env;
  };
  const run = (argv: string[]) => {
    const env = envOf();
    const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd: dir, env });
    return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
  };
  const ok = (...argv: string[]) => {
    const r = run(argv);
    if (r.code !== 0) throw new Error(`werk ${argv.join(" ")} failed: ${r.out}${r.err}`);
    return r.out;
  };
  const add = (id: string, parent: string, decided = true) => {
    ok("add", id, "--title", `Card ${id}`, "--why", "w", "--parent", parent, "--who", "me");
    ok("accept", id, "--actor", "you");
    if (decided) {
      ok("kill", id, "--form", "revisit");
      ok("status", id, "decided");
    }
  };
  const play = (s: object) => {
    scriptPath = join(home, `script-${n++}.json`);
    writeFileSync(scriptPath, JSON.stringify(s));
  };
  const log = () => readFileSync(join(mapDir, "log.jsonl"), "utf8").split("\n").filter(Boolean);
  const nodes = () => log().map((l) => JSON.parse(l));
  const boardEvents = () => {
    const f = join(mapDir, "board.jsonl");
    return existsSync(f)
      ? readFileSync(f, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l))
      : [];
  };
  /** Keeps the two root cards of the base and drops the rest of its log, so a card version can be set exactly. */
  const trimLog = () => {
    const lines = log().slice(0, 2);
    writeFileSync(join(mapDir, "log.jsonl"), `${lines.join("\n")}\n`);
  };
  const pad = (to: number) => {
    while (log().length < to) ok("say", "what", "pad");
  };
  const boardWrite = async (events: object[]) => {
    const { openBoard } = await import(resolve(root, "server/board/store"));
    (await openBoard(mapDir)).write(events);
  };
  return { dir, homeDir: home, env: envOf, run, ok, add, play, mapDir, log, nodes, boardEvents, trimLog, pad, boardWrite };
}

/** A project with the decided subtree app-login and its first-tier card login-form at log line 12. */
function login() {
  const p = project();
  p.trimLog();
  p.add("app-login", "what");
  p.pad(8);
  p.add("login-form", "app-login");
  expect(p.log().length).toBe(12);
  return p;
}

const ticketIds = (out: string) => out.split("\n").filter((l) => /^app-login\/\d+ /.test(l));
const CITES = ["app-login", "login-form"];

/** Reads the launch record beside the last played script. */
function records(p: ReturnType<typeof project>, home: string) {
  const files = readdirSync(home).filter((f) => f.endsWith(".launches.jsonl"));
  return files.flatMap((f) =>
    readFileSync(join(home, f), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l)),
  );
}
const writerPrompts = (rs: any[]) =>
  rs.filter((r) => r.type === "message" && r.role === "ticket-writer").map((r) => r.text as string);
const writerLaunches = (rs: any[]) =>
  rs.filter((r) => r.type === "launch" && r.role === "ticket-writer").length;

/** One ticket-writer reply that writes the named tickets and answers. */
const reply = (files: Record<string, string>, answers: unknown[]) => [
  ...Object.entries(files).map(([name, text]) => edit(`tickets/${name}`, text)),
  edit("answers.json", JSON.stringify(answers)),
  edit("dropped.json", "[]"),
  { event: result },
];
const specReply = [edit("spec.md", SPEC), edit("answers.json", "[]"), { event: result }];
const twoWriters = (a: unknown[], b: unknown[], c?: unknown[]) => ({
  roles: {
    "spec-writer": { replies: [specReply] },
    "ticket-writer": { replies: c ? [a, b, c] : [a, b] },
  },
});

/** The home folder of the project's runs holds the launch record. */
function homeOf(p: ReturnType<typeof project>) {
  return p.homeDir;
}

const flat = (prefix: string, n: number) =>
  Object.fromEntries(
    Array.from({ length: n }, (_, i) => [
      `${i + 1}-t.md`,
      ticket({ title: `${prefix} ${i + 1}`, cites: CITES }),
    ]),
  );

describe("plan rewrite", () => {
  test("12.1 a chain of seven goes back to a fresh ticket writer", () => {
    const p = login();
    const chain = Object.fromEntries(
      Array.from({ length: 7 }, (_, i) => [
        `${i + 1}-t.md`,
        ticket({
          title: `First ${i + 1}`,
          cites: CITES,
          ...(i === 0 ? {} : { blockedBy: String(i) }),
        }),
      ]),
    );
    p.play(
      twoWriters(
        reply(chain, [{ id: "ans-one", title: "One", why: "w", body: "b" }]),
        reply(flat("Second", 7), [{ id: "ans-two", title: "Two", why: "w", body: "b" }]),
      ),
    );
    const r = p.run(["plan", "app-login"]);
    expect(r.code).toBe(0);
    const rs = records(p, homeOf(p));
    expect(writerLaunches(rs)).toBe(2);
    const prompts = writerPrompts(rs);
    expect(prompts[1]).toContain("7 tickets");
    for (let i = 1; i <= 7; i++) expect(prompts[1]).toContain(`#${i}`);
    const list = p.run(["ticket", "list"]).out;
    expect(list).toContain("Second 1");
    expect(list).not.toContain("First 1");
    expect(ticketIds(list).length).toBe(7);
    const ids = p.nodes().filter((e: any) => e.type === "added").map((e: any) => e.id);
    expect(ids).toContain("ans-two");
    expect(ids).not.toContain("ans-one");
  });

  test("12.2 a non-root ticket that holds back five of eight goes back", () => {
    const p = login();
    const by = [undefined, "1", "2", "2", "2", "2", "2", "1"];
    const files = Object.fromEntries(
      by.map((b, i) => [
        `${i + 1}-t.md`,
        ticket({ title: `First ${i + 1}`, cites: CITES, ...(b ? { blockedBy: b } : {}) }),
      ]),
    );
    p.play(twoWriters(reply(files, []), reply(flat("Second", 8), [])));
    const r = p.run(["plan", "app-login"]);
    const rs = records(p, homeOf(p));
    expect(writerLaunches(rs)).toBe(2);
    expect(writerPrompts(rs)[1]).toContain("#2");
    expect(writerPrompts(rs)[1]).toContain("5 of the other");
    expect(r.code).toBe(0);
  });

  test("12.3 a root ticket that every other waits on starts no rewrite", () => {
    const p = login();
    const files = Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [
        `${i + 1}-t.md`,
        ticket({ title: `Star ${i + 1}`, cites: CITES, ...(i === 0 ? {} : { blockedBy: "1" }) }),
      ]),
    );
    p.play(twoWriters(reply(files, []), reply(flat("Second", 8), [])));
    const r = p.run(["plan", "app-login"]);
    expect(r.code).toBe(0);
    expect(writerLaunches(records(p, homeOf(p)))).toBe(1);
    const list = p.run(["ticket", "list"]).out;
    expect(ticketIds(list).length).toBe(8);
    expect(list).toContain("Star 8");
  });

  test("12.4 three bad attempts give three launches, then the tickets are placed", () => {
    const p = login();
    // Each attempt leaves one ticket without an acceptance criterion, and never cites login-form.
    const attempt = (k: string, bad: number) =>
      Object.fromEntries(
        [1, 2, 3].map((n) => [
          `${n}-${k}${n}.md`,
          ticket({ title: `${k} ${n}`, cites: ["app-login"], criteria: n !== bad }),
        ]),
      );
    // Same file names every attempt, so an attempt overwrites the one before.
    const named = (k: string, bad: number) => {
      const out: Record<string, string> = {};
      for (const [name, text] of Object.entries(attempt(k, bad))) {
        out[`${name.split("-")[0]}-t.md`] = text;
      }
      return out;
    };
    p.play(
      twoWriters(
        reply(named("A", 2), [{ id: "ans-a", title: "A", why: "w", body: "b" }]),
        reply(named("B", 3), [{ id: "ans-b", title: "B", why: "w", body: "b" }]),
        reply(named("C", 1), [{ id: "ans-c", title: "C", why: "w", body: "b" }]),
      ),
    );
    const r = Bun.spawnSync([process.execPath, main, "plan", "app-login"], {
      cwd: p.dir,
      env: p.env(),
      stdin: null,
      timeout: 60000,
    });
    const out = r.stdout.toString() + r.stderr.toString();
    expect(r.exitCode).toBe(1);
    const rs = records(p, homeOf(p));
    expect(writerLaunches(rs)).toBe(3);
    const prompts = writerPrompts(rs);
    expect(prompts[1]).toMatch(/#login-form(?![\w-])/);
    expect(prompts[1]).toContain("2-t.md");
    expect(prompts[2]).toMatch(/#login-form(?![\w-])/);
    expect(prompts[2]).toContain("3-t.md");
    expect(out).toContain("1-t.md");
    const list = p.run(["ticket", "list"]).out;
    expect(list).toContain("C 2");
    expect(list).toContain("C 3");
    expect(list).not.toContain("A 2");
    expect(list).not.toContain("B 2");
  });

  test("12.5 an unknown command name shows an error and starts no writer", () => {
    const p = login();
    p.play(twoWriters(reply(flat("Second", 2), []), reply(flat("Second", 2), [])));
    const before = p.boardEvents().length;
    const r = p.run(["plans", "app-login"]);
    expect(r.code).not.toBe(0);
    expect((r.out + r.err).toLowerCase()).toMatch(/unknown|not known|no such|not a/);
    expect((r.out + r.err)).toContain("plans");
    const rs = records(p, homeOf(p));
    expect(writerLaunches(rs)).toBe(0);
    expect(p.boardEvents().length).toBe(before);
  });
});
