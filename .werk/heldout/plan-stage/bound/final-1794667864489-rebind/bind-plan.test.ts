// Held-out tests of plan-stage/10 and 11, bound again for the merged product: the ticket stage and the rewrite follow the spec stage.
// Held-out tests of plan-stage/11: the plan verb with the ticket stage, at the command line with the scripted fake agent.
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
        replies: [1, 2, 3].map(() => [
          ...Object.entries(w.files).map(([name, text]) => edit(`tickets/${name}`, text)),
          ...(w.answers === undefined ? [] : [edit("answers.json", JSON.stringify(w.answers))]),
          ...(w.dropped === undefined ? [] : [edit("dropped.json", JSON.stringify(w.dropped))]),
          { event: result },
        ]),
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
  const run = (argv: string[]) => {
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
  const launches = () =>
    existsSync(`${scriptPath}.launches.jsonl`)
      ? readFileSync(`${scriptPath}.launches.jsonl`, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l))
      : [];
  return {
    dir,
    launches,
    run,
    ok,
    add,
    play,
    mapDir,
    log,
    nodes,
    boardEvents,
    trimLog,
    pad,
    boardWrite,
  };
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

const SPEC10 = "## User stories\n\n1. As a person, I want the thing\n";
const ANSWER = (id: string) => ({ id, title: `Answer ${id}`, why: "it follows", body: "b" });
/** A spec writer script; a ticket writer that writes nothing follows, so the plan has a writer for its next stage. */
const specScript = (answers: unknown[]) => ({
  roles: {
    "spec-writer": {
      replies: [
        [edit("spec.md", SPEC10), edit("answers.json", JSON.stringify(answers)), { event: result }],
      ],
    },
    "ticket-writer": { replies: [1, 2, 3].map(() => [{ event: result }]) },
  },
});
const start = (run: string, subtree: string) => ({
  type: "run_started",
  run,
  subtree,
  pid: process.pid,
  stamp: { commit: "abc" },
});

describe("bound again", () => {
  test("10.2 a plan with an open second-tier card writes a spec and proposes ghosts", () => {
    const p = project();
    p.add("checkout", "what");
    p.add("pay-method", "checkout");
    p.add("payments", "what");
    p.add("pay-retry", "payments", false);
    p.ok("link", "pay-method", "payments", "--type", "depends_on", "--why", "needs payments");
    const before = readdirSync(p.dir)
      .filter((f) => f !== ".werk")
      .sort();
    p.play(specScript([ANSWER("a1"), ANSWER("a2")]));
    const r = p.run(["plan", "checkout"]);
    const lines = r.out.split("\n").filter(Boolean);
    expect(lines.filter((l) => /scope/i.test(l)).length).toBe(1);
    expect(lines.filter((l) => /spec written/i.test(l)).length).toBe(1);
    const msg = p.launches().find((l: any) => l.type === "message" && l.role === "spec-writer");
    expect(msg.text).toContain("pay-method");
    expect(msg.text).not.toContain("pay-retry");
    const log = p.nodes();
    for (const id of ["a1", "a2"]) {
      const added = log.find((e: any) => e.type === "added" && e.id === id);
      expect(added).toBeTruthy();
      expect(added.parent).toBe("checkout");
      expect(added.who).toBe("me");
      expect(log.some((e: any) => e.type === "accepted" && e.id === id)).toBe(false);
    }
    expect(readFileSync(join(p.mapDir, "plans", "checkout", "spec.md"), "utf8")).toBe(SPEC10);
    expect(
      readdirSync(p.dir)
        .filter((f) => f !== ".werk")
        .sort(),
    ).toEqual(before);
    const count = p.nodes().length;
    p.play(specScript([]));
    p.run(["plan", "checkout"]);
    expect(p.nodes().length).toBe(count);
  });

  test("10.5 a plan goes on during a run on a sibling once the ancestor run has ended", async () => {
    const p = project();
    p.add("shop", "what");
    p.add("checkout", "shop");
    p.add("catalog", "shop");
    p.add("pay-card", "checkout");
    await p.boardWrite([start("r-shop", "shop")]);
    await p.boardWrite([{ type: "run_ended", run: "r-shop", how: "finished", reason: "done" }]);
    await p.boardWrite([start("r-cat", "catalog")]);
    p.play(specScript([]));
    const r = p.run(["plan", "checkout"]);
    expect(r.err).not.toContain("r-cat");
    expect(r.err).not.toContain("r-shop");
    expect(p.launches().some((l: any) => l.type === "launch" && l.role === "spec-writer")).toBe(
      true,
    );
  });
});

const ticketIds = (out: string) => out.split("\n").filter((l) => /^app-login\/\d+ /.test(l));

describe("plan ticket stage, bound again", () => {
  test("11.2 an uncited first-tier card fails the plan, an uncited second-tier or built card does not", async () => {
    const p = project();
    p.trimLog();
    p.add("app-login", "what");
    p.add("ui-kit", "what");
    p.add("login-form-labels", "ui-kit");
    p.add("login-form", "app-login");
    p.add("login-session", "app-login");
    p.ok("link", "login-form", "ui-kit", "--type", "depends_on", "--why", "needs the kit");
    // login-session is built: a done ticket cites it at its current version.
    // The version is the log line of its last change: its decided status.
    const version = p.nodes().findLastIndex((e: any) => e.id === "login-session") + 1;
    await p.boardWrite([
      {
        type: "ticket_planned",
        id: "old/1",
        title: "Old",
        blocked_by: [],
        cards: { "login-session": version },
      },
      { type: "ticket_moved", id: "old/1", to: "building", reason: "start", actor: "me" },
      { type: "ticket_moved", id: "old/1", to: "merging", reason: "built", actor: "me" },
      { type: "ticket_moved", id: "old/1", to: "done", reason: "merged", actor: "me" },
    ]);
    p.play(
      script({
        files: { "1-shell.md": ticket({ title: "Login shell", cites: ["app-login", "ui-kit"] }) },
        answers: [],
        dropped: [],
      }),
    );
    const r = p.run(["plan", "app-login"]);
    expect(r.code).toBe(1);
    const out = r.out + r.err;
    expect(out).toMatch(/#login-form(?![\w-])/);
    expect(out).not.toContain("login-form-labels");
    expect(out).not.toContain("login-session");
    const list = ticketIds(p.run(["ticket", "list"]).out);
    expect(list.find((l) => l.startsWith("app-login/1 "))).toMatch(/^app-login\/1\s+ready/);
  });

  test("11.3 a ticket without an acceptance criterion stays off, a missing blocker blocks only its ticket", () => {
    const p = login();
    const cites = ["app-login", "login-form"];
    p.play(
      script({
        files: {
          "1-one.md": ticket({ title: "One", cites }),
          "2-two.md": ticket({ title: "Two", cites }),
          "3-three.md": ticket({ title: "Three", cites, criteria: false }),
          "4-four.md": ticket({ title: "Four", cites, blockedBy: "9" }),
        },
        answers: [],
        dropped: [],
      }),
    );
    const r = p.run(["plan", "app-login"]);
    expect(r.code).toBe(1);
    const out = r.out + r.err;
    const line = out.split("\n").find((l) => l.startsWith("3-three.md")) as string;
    expect(line).toBeTruthy();
    expect(line).toMatch(/acceptance criterion/);
    const list = ticketIds(p.run(["ticket", "list"]).out);
    expect(list.some((l) => l.startsWith("app-login/3 "))).toBe(false);
    const four = list.find((l) => l.startsWith("app-login/4 ")) as string;
    expect(four).toMatch(/^app-login\/4\s+blocked/);
    expect(four).toMatch(/blocked-by/);
    expect(four).toContain("9");
    expect(list.find((l) => l.startsWith("app-login/1 "))).toMatch(/^app-login\/1\s+ready/);
    expect(list.find((l) => l.startsWith("app-login/2 "))).toMatch(/^app-login\/2\s+ready/);
  });
});
