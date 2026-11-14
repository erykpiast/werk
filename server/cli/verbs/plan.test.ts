// The named behaviours of the plan verb's spec stage, at the command line with the scripted fake agent.
// See #how-pipeline-seam, #plan-stage, #plan-answers and #build-run-guard.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decidedCard, dependsOn, openCard } from "../../../test/map-build";
import { freshProject } from "../../../test/project";
import { loadBoardEventTypes } from "../../board/load-events";
import { openBoard } from "../../board/store";
import { loadEventTypes } from "../../map/load-events";
import { openStore } from "../../map/store";

const project = freshProject();
let script: string;
let work: string;
let target: string;

const result = {
  type: "result",
  total_cost_usd: 0.1,
  usage: { input_tokens: 1, output_tokens: 1 },
};
const SPEC = "## User stories\n\n1. As a person, I want the thing\n";
const ANSWER = (id: string) => ({ id, title: `Answer ${id}`, why: "it follows", body: "b" });

const edit = (path: string, content: string) => ({ edit: { path, content } });
const ticket = (over: { cites?: string; blocked?: string; criteria?: string } = {}) =>
  [
    "title: A person gets the thing",
    `cites: ${over.cites ?? "app, base"}`,
    `blocked_by: ${over.blocked ?? ""}`,
    "stories: 1",
    "touches: thing module",
    "",
    "## What to build",
    "",
    "A person gets the thing.",
    "",
    "## Acceptance criteria",
    "",
    over.criteria ?? "- [ ] The thing works.",
    "",
    "## Checks",
    "",
    "- `make test`",
    "",
  ].join("\n");
/** The ticket writer's reply: the given files, an answer list and a dropped list. */
const tickets = (
  files: Record<string, string> = { "tickets/01-thing.md": ticket() },
  dropped: unknown[] | null = [],
  answers: unknown[] | undefined = [],
) => {
  const reply = [
    ...Object.entries(files).map(([path, content]) => edit(path, content)),
    ...(answers === undefined ? [] : [edit("answers.json", JSON.stringify(answers))]),
    ...(dropped === null ? [] : [edit("dropped.json", JSON.stringify(dropped))]),
    { event: result },
  ];
  // A failing set goes back to a fresh writer, so every launch plays the same reply.
  return { replies: [reply, reply, reply] };
};
const writer = (
  spec: string | undefined,
  answers: unknown[] | undefined,
  extra: object[] = [],
  ticketWriter: object = tickets(),
) => ({
  roles: {
    "ticket-writer": ticketWriter,
    "spec-writer": {
      replies: [
        [
          ...extra,
          ...(spec === undefined ? [] : [edit("spec.md", spec)]),
          ...(answers === undefined ? [] : [edit("answers.json", JSON.stringify(answers))]),
          { event: result },
        ],
      ],
    },
  },
});
const play = (script_: object) => writeFileSync(script, JSON.stringify(script_));
const launches = () => {
  try {
    return readFileSync(`${script}.launches.jsonl`, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  } catch {
    return [];
  }
};
const dir = () => join(project.dir, ".werk");

beforeEach(async () => {
  await loadBoardEventTypes();
  await loadEventTypes();
  work = realpathSync(mkdtempSync(join(tmpdir(), "werk-plan-test-")));
  target = join(work, "target");
  mkdirSync(target);
  script = join(work, "script.json");
  process.env.WERK_AGENT_SCRIPT = script;
  const store = await openStore(dir());
  store.write([...decidedCard("app"), ...decidedCard("base"), dependsOn("app", "base")]);
});
afterEach(() => {
  delete process.env.WERK_AGENT_SCRIPT;
  rmSync(work, { recursive: true, force: true });
});

describe("plan", () => {
  test("an open first-tier card stops the plan, names it and starts no agent", async () => {
    (await openStore(dir())).write(openCard("app-open", "app"));
    play(writer(SPEC, []));
    const run = project.run(["plan", "app"]);
    expect(run.code).toBe(2);
    expect(run.err).toContain("#app-open");
    expect(launches()).toEqual([]);
  });

  test("a plan that stops on an open card writes a stopped end with the reason", async () => {
    (await openStore(dir())).write(openCard("app-open", "app"));
    play(writer(SPEC, []));
    expect(project.run(["plan", "app"]).code).toBe(2);
    const { plans } = (await openBoard(dir())).read().board;
    expect(plans?.["plan-app"]).toMatchObject({ ended: "stopped" });
    expect(plans?.["plan-app"]?.reason).toContain("#app-open");
  });

  test("an open second-tier card does not stop the plan and is not in the prompt", async () => {
    (await openStore(dir())).write(openCard("base-open", "base"));
    play(writer(SPEC, []));
    const run = project.run(["plan", "app"]);
    expect(run.err).toBe("");
    expect(run.code).toBe(0);
    const [message] = launches().filter((l) => l.type === "message");
    expect(message.text).toContain("#app");
    expect(message.text).not.toContain("base-open");
  });

  test("the spec writer starts in the plan folder of the store and the target gets no file", () => {
    play(writer(SPEC, []));
    for (const args of [
      ["init", "--quiet", "-b", "main"],
      ["commit", "--allow-empty", "--quiet", "-m", "base"],
    ]) {
      Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: target });
    }
    const board = project.run(["target", target]);
    expect(board.code).toBe(0);
    const run = project.run(["plan", "app"]);
    expect(run.code).toBe(0);
    const folder = join(dir(), "plans", "app");
    expect(readFileSync(join(folder, "spec.md"), "utf8")).toBe(SPEC);
    const status = Bun.spawnSync(["git", "status", "--porcelain"], { cwd: target });
    expect(status.stdout.toString()).toBe("");
    const [message] = launches().filter((l) => l.type === "message");
    expect(message.text).toContain(target);
    expect(run.out).toContain("plan:");
  });

  test("two answers become two ghost cards under the root, decided by me", async () => {
    play(writer(SPEC, [ANSWER("a1"), ANSWER("a2")]));
    const run = project.run(["plan", "app"]);
    expect(run.code).toBe(0);
    const { map } = (await openStore(dir())).read();
    for (const id of ["a1", "a2"]) {
      expect(map.nodes.get(id)).toMatchObject({ ghost: true, parent: "app", who: "me" });
    }
  });

  test("an empty answer list proposes no card", async () => {
    play(writer(SPEC, []));
    const before = (await openStore(dir())).read().map.nodes.size;
    expect(project.run(["plan", "app"]).code).toBe(0);
    expect((await openStore(dir())).read().map.nodes.size).toBe(before);
  });

  test("a missing answer list stops the plan and says so", () => {
    play(writer(SPEC, undefined));
    const run = project.run(["plan", "app"]);
    expect(run.code).toBe(2);
    expect(run.err).toContain("answer list file is missing");
  });

  test("an answer id that exists stops the plan, names it and proposes nothing", async () => {
    play(writer(SPEC, [ANSWER("a1"), ANSWER("base")]));
    const run = project.run(["plan", "app"]);
    expect(run.code).toBe(2);
    expect(run.err).toContain("base");
    expect((await openStore(dir())).read().map.nodes.has("a1")).toBe(false);
  });

  test("a spec with no numbered user story stops the plan", () => {
    play(writer("## User stories\n\nnone\n", []));
    const run = project.run(["plan", "app"]);
    expect(run.code).toBe(2);
    expect(run.err).toContain("no numbered user story");
  });

  test("a writer that hangs past the silence cap stops the plan and names the writer and the silence", () => {
    play({
      roles: { "spec-writer": { replies: [[{ event: { type: "assistant" } }]], hang: true } },
    });
    const run = project.run(["plan", "app", "--silence", "1"]);
    expect(run.code).toBe(2);
    expect(run.err).toContain("spec writer");
    expect(run.err).toContain("silence");
  });

  test("a writer that crashes stops the plan and names the writer", () => {
    play({ roles: { "spec-writer": { replies: [[{ crash: true }]], exit: 1 } } });
    const run = project.run(["plan", "app"]);
    expect(run.code).toBe(2);
    expect(run.err).toContain("spec writer");
  });

  test("a run on an ancestor refuses the plan and names the run; a run on a sibling does not", async () => {
    (await openStore(dir())).write(decidedCard("sibling"));
    const board = await openBoard(dir());
    board.write([
      {
        type: "run_started",
        run: "r-sib",
        subtree: "sibling",
        pid: process.pid,
        stamp: { commit: "abc" },
      },
    ]);
    play(writer(SPEC, []));
    expect(project.run(["plan", "app"]).code).toBe(0);
    board.write([
      {
        type: "run_started",
        run: "r-top",
        subtree: "what",
        pid: process.pid,
        stamp: { commit: "abc" },
      },
    ]);
    const refused = project.run(["plan", "app"]);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("r-top");
  });

  const board = async () => (await openBoard(dir())).read().board;

  test("a scripted plan with good tickets puts every ticket on the board and exits 0", async () => {
    play(
      writer(SPEC, [], [], tickets({ "tickets/01-a.md": ticket(), "tickets/02-b.md": ticket() })),
    );
    const run = project.run(["plan", "app"]);
    expect(run.code).toBe(0);
    const held = (await board()).tickets;
    expect(held.get("app/1")?.column).toBe("ready");
    expect(held.get("app/2")?.column).toBe("ready");
  });

  test("a plan writes a start, its steps and an ok end, and each placed ticket carries the plan id", async () => {
    play(writer(SPEC, []));
    expect(project.run(["plan", "app"]).code).toBe(0);
    const log = readFileSync((await openBoard(dir())).path, "utf8")
      .split("\n")
      .filter((l) => l !== "")
      .map((l) => JSON.parse(l) as { type: string; plan?: string; step?: string; how?: string });
    const plan = log.filter((e) => e.type.startsWith("plan_"));
    expect(plan.map((e) => e.type)).toEqual([
      "plan_started",
      "plan_stepped",
      "plan_stepped",
      "plan_stepped",
      "plan_ended",
    ]);
    expect(plan.filter((e) => e.step).map((e) => e.step)).toEqual([
      "spec writer",
      "ticket writer",
      "placing the tickets",
    ]);
    expect(plan.at(-1)?.how).toBe("ok");
    expect((await board()).tickets.get("app/1")?.plan).toBe("plan-app");
  });

  test("each placed ticket records the current version of each card it cites", async () => {
    play(writer(SPEC, []));
    expect(project.run(["plan", "app"]).code).toBe(0);
    const cards = (await board()).tickets.get("app/1")?.cards ?? {};
    expect(Object.keys(cards).sort()).toEqual(["app", "base"]);
    expect(cards.app).toBeGreaterThan(0);
  });

  test("a first-tier card that no ticket cites is reported and the plan exits 1", async () => {
    play(writer(SPEC, [], [], tickets({ "tickets/01-a.md": ticket({ cites: "app" }) })));
    const run = project.run(["plan", "app"]);
    expect(run.code).toBe(1);
    expect(run.out).toContain("#base");
    expect((await board()).tickets.get("app/1")?.column).toBe("ready");
  });

  test("an uncited second-tier card is not reported", async () => {
    (await openStore(dir())).write([...decidedCard("deep"), dependsOn("base", "deep")]);
    play(writer(SPEC, []));
    const run = project.run(["plan", "app"]);
    expect(run.out).not.toContain("#deep");
    expect(run.code).toBe(0);
  });

  test("a ticket with no acceptance criterion stays off the board and is reported", async () => {
    play(
      writer(
        SPEC,
        [],
        [],
        tickets({
          "tickets/01-a.md": ticket(),
          "tickets/02-b.md": ticket({ criteria: "nothing" }),
        }),
      ),
    );
    const run = project.run(["plan", "app"]);
    expect(run.code).toBe(1);
    expect(run.out).toContain("02-b.md");
    const held = (await board()).tickets;
    expect(held.has("app/2")).toBe(false);
    expect(held.get("app/1")?.column).toBe("ready");
  });

  test("a ticket that names a missing blocker is blocked with the check as its reason", async () => {
    play(
      writer(
        SPEC,
        [],
        [],
        tickets({ "tickets/01-a.md": ticket(), "tickets/02-b.md": ticket({ blocked: "9" }) }),
      ),
    );
    const run = project.run(["plan", "app"]);
    expect(run.code).toBe(1);
    const held = (await board()).tickets;
    expect(held.get("app/2")?.column).toBe("blocked");
    expect(held.get("app/2")?.reason).toContain("blocked-by");
    expect(held.get("app/1")?.column).toBe("ready");
  });

  test("a missing dropped list exits 2 and places nothing", async () => {
    play(writer(SPEC, [], [], tickets(undefined, null)));
    const run = project.run(["plan", "app"]);
    expect(run.code).toBe(2);
    expect(run.err).toContain("dropped list file is missing");
    expect((await board()).tickets.size).toBe(0);
  });

  test("a malformed answer list of the ticket writer exits 2 and places nothing", async () => {
    play(writer(SPEC, [], [], tickets(undefined, [], [{ id: "x" }])));
    const run = project.run(["plan", "app"]);
    expect(run.code).toBe(2);
    expect((await board()).tickets.size).toBe(0);
  });

  test("the ticket writer's answers become ghost cards under the root", async () => {
    play(writer(SPEC, [], [], tickets(undefined, [], [ANSWER("t1")])));
    expect(project.run(["plan", "app"]).code).toBe(0);
    const { map } = (await openStore(dir())).read();
    expect(map.nodes.get("t1")).toMatchObject({ ghost: true, parent: "app" });
  });

  test("a second plan puts a building ticket back, replans an open one and archives a dropped one", async () => {
    const titled = (title: string) => ticket().replace("A person gets the thing", title);
    const files = {
      "tickets/01-a.md": ticket(),
      "tickets/02-b.md": ticket(),
      "tickets/03-c.md": ticket(),
    };
    const first = tickets(files).replies[0] as object[];
    const second = tickets(
      {
        "tickets/01-a.md": titled("Rewritten while building"),
        "tickets/02-b.md": titled("Rewritten open"),
        "tickets/03-c.md": ticket(),
      },
      [
        { ticket: 3, reason: "No spec story asks for it." },
        { ticket: 1, reason: "A building ticket is never archived by a plan." },
        { ticket: 9, reason: "Not on the board." },
      ],
    ).replies[0] as object[];
    const specReply = [edit("spec.md", SPEC), edit("answers.json", "[]"), { event: result }];
    play({
      roles: {
        "ticket-writer": { replies: [first, second] },
        "spec-writer": { replies: [specReply, specReply] },
      },
    });
    expect(project.run(["plan", "app"]).code).toBe(0);
    (await openBoard(dir())).write([
      { type: "ticket_moved", id: "app/1", to: "building", actor: "me" },
    ]);
    const run = project.run(["plan", "app"]);
    expect(run.out).toContain("app/1");
    expect(readFileSync(join(dir(), "plans", "app", "tickets", "01-a.md"), "utf8")).toBe(ticket());
    const held = (await board()).tickets;
    expect(held.get("app/2")).toMatchObject({ title: "Rewritten open", column: "ready" });
    expect(held.get("app/3")).toMatchObject({
      archived: true,
      archive: { actor: "plan", reason: "No spec story asks for it." },
    });
    expect(held.get("app/1")?.archived).toBe(false);
    expect(held.has("app/9")).toBe(false);
    // The second plan reuses the plan id, so the board holds one plan for the subtree.
    expect(Object.keys((await board()).plans ?? {})).toEqual(["plan-app"]);
    expect((await board()).plans?.["plan-app"]?.ended).toBe("ok");
  });

  const chainOf = (n: number) =>
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => [
        `tickets/0${i + 1}-t.md`,
        ticket({ blocked: i === 0 ? "" : String(i) }),
      ]),
    );
  const reply = (files: Record<string, string>, answers: unknown[] = []) =>
    tickets(files, [], answers).replies[0] as object[];
  const writerLaunches = () =>
    launches().filter((l) => l.type === "message" && l.role === "ticket-writer");

  test("a chain of seven starts a second ticket writer that names the chain", () => {
    // The fake writer cannot delete files, so the good set rewrites all seven.
    const good = Object.fromEntries(Object.keys(chainOf(7)).map((f) => [f, ticket()]));
    play(writer(SPEC, [], [], { replies: [reply(chainOf(7)), reply(good)] }));
    expect(project.run(["plan", "app"]).code).toBe(0);
    const sent = writerLaunches();
    expect(sent).toHaveLength(2);
    expect(sent[1].text).toContain("blocked_by chain is 7 tickets long");
  });

  test("a non-root ticket that holds back five of eight starts a rewrite that names it", () => {
    const files: Record<string, string> = {
      "tickets/01-t.md": ticket(),
      "tickets/02-t.md": ticket({ blocked: "1" }),
    };
    for (let i = 3; i <= 7; i++) files[`tickets/0${i}-t.md`] = ticket({ blocked: "2" });
    files["tickets/08-t.md"] = ticket();
    play(writer(SPEC, [], [], { replies: [reply(files), reply(files)] }));
    project.run(["plan", "app"]);
    const sent = writerLaunches();
    expect(sent.length).toBeGreaterThanOrEqual(2);
    expect(sent[1].text).toContain("ticket #2 holds back 5");
  });

  test("a root that every other ticket waits on starts no rewrite", () => {
    const files: Record<string, string> = { "tickets/01-t.md": ticket() };
    for (let i = 2; i <= 8; i++) files[`tickets/0${i}-t.md`] = ticket({ blocked: "1" });
    play(writer(SPEC, [], [], tickets(files)));
    expect(project.run(["plan", "app"]).code).toBe(0);
    expect(writerLaunches()).toHaveLength(1);
  });

  test("three bad attempts give three ticket writer launches, then the tickets are placed", async () => {
    const bad = reply(chainOf(7));
    play(writer(SPEC, [], [], { replies: [bad, bad, bad] }));
    project.run(["plan", "app"]);
    expect(writerLaunches()).toHaveLength(3);
    expect((await board()).tickets.size).toBe(7);
  });

  test("only the answers of the placed attempt become ghost cards", async () => {
    // The fake writer cannot delete files, so the good set rewrites all seven.
    const good = Object.fromEntries(Object.keys(chainOf(7)).map((f) => [f, ticket()]));
    play(
      writer(SPEC, [], [], {
        replies: [reply(chainOf(7), [ANSWER("first")]), reply(good, [ANSWER("second")])],
      }),
    );
    expect(project.run(["plan", "app"]).code).toBe(0);
    const { map } = (await openStore(dir())).read();
    expect(map.nodes.has("first")).toBe(false);
    expect(map.nodes.get("second")).toMatchObject({ ghost: true });
  });

  describe("with the run flag", () => {
    const withTarget = () => {
      writeFileSync(join(target, "Makefile"), "test:\n\tfalse\n");
      for (const args of [
        ["init", "--quiet", "-b", "main"],
        ["add", "Makefile"],
        ["commit", "--quiet", "-m", "base"],
      ]) {
        Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], {
          cwd: target,
        });
      }
      expect(project.run(["target", target]).code).toBe(0);
    };
    const events = async () =>
      readFileSync((await openBoard(dir())).path, "utf8")
        .split("\n")
        .filter((l) => l !== "")
        .map((l) => JSON.parse(l) as { type: string; plan?: string });

    test("a plan that ends ok runs the merge loop, and the run start names the plan id", async () => {
      withTarget();
      // A red check in a one-pass build parks the ticket, so the run ends at once.
      const idle = { replies: Array.from({ length: 12 }, () => [{ event: result }]) };
      const scripted = writer(SPEC, []);
      play({ roles: { ...scripted.roles, builder: idle } });
      project.run(["plan", "app", "--run", "--cap", "1"]);
      const types = (await events()).map((e) => e.type);
      expect(types.indexOf("run_started")).toBeGreaterThan(types.indexOf("plan_ended"));
      const started = (await events()).find((e) => e.type === "run_started");
      expect(started?.plan).toBe("plan-app");
    });

    test("a plan that stops on an open card writes no run start", async () => {
      withTarget();
      (await openStore(dir())).write(openCard("app-open", "app"));
      play(writer(SPEC, []));
      expect(project.run(["plan", "app", "--run"]).code).toBe(2);
      expect((await events()).some((e) => e.type === "run_started")).toBe(false);
    });

    test("a run in progress on an ancestor refuses the call before any agent launch", async () => {
      withTarget();
      (await openBoard(dir())).write([
        {
          type: "run_started",
          run: "r-top",
          subtree: "what",
          pid: process.pid,
          stamp: { commit: "abc" },
        },
      ]);
      play(writer(SPEC, []));
      const refused = project.run(["plan", "app", "--run"]);
      expect(refused.code).toBe(2);
      expect(refused.err).toContain("r-top");
      expect(launches()).toEqual([]);
    });

    test("a plan without the flag writes no run start", async () => {
      withTarget();
      play(writer(SPEC, []));
      expect(project.run(["plan", "app"]).code).toBe(0);
      expect((await events()).some((e) => e.type === "run_started")).toBe(false);
    });

    test("a stop signal during the plan ends the plan stopped by a person and starts no run", async () => {
      withTarget();
      play(writer(SPEC, [], [{ sleep: 60000 }]));
      const proc = Bun.spawn(
        [process.execPath, join(import.meta.dirname, "..", "main.ts"), "plan", "app", "--run"],
        { cwd: project.dir, stdout: "pipe", stderr: "pipe" },
      );
      for (let i = 0; i < 300; i += 1) {
        if ((await events()).some((e) => e.type === "plan_stepped")) break;
        await Bun.sleep(50);
      }
      // The spec writer sleeps, so the plan is still running when the signal comes.
      await Bun.sleep(300);
      proc.kill("SIGTERM");
      expect(await proc.exited).toBe(2);
      const { plans, runs } = (await openBoard(dir())).read().board;
      expect(plans?.["plan-app"]).toMatchObject({
        ended: "stopped",
        reason: "stopped by a person",
      });
      expect(runs ?? {}).toEqual({});
    });
  });

  test("the help lists the plan verb with its flags", () => {
    const help = project.run(["help"]).out;
    expect(help).toContain("plan");
    expect(help).toContain("--timeout");
    expect(help).toContain("--silence");
    expect(help).toContain("--run");
  });
});
