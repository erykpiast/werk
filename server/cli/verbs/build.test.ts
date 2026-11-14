// The named behaviours of the build verb, at the command line with the scripted fake agent.
// See #how-pipeline-seam and #build-ticket.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freshProject } from "../../../test/project";
import { foldBoard } from "../../board/fold";
import { loadBoardEventTypes } from "../../board/load-events";
import { openBoard } from "../../board/store";
import { foldLog } from "../../map/fold";
import { loadEventTypes } from "../../map/load-events";
import { recoverDeadBuilds } from "../../pipeline/dead-builds";
import { closureCards } from "../../pipeline/grade";
import { freshenSteps } from "../../pipeline/step-author";

const project = freshProject();
let target: string;
let script: string;
let work: string;

const TICKET = `title: Show the thing
cites: a
blocked_by:
stories: 1
touches: thing

## What to build

Make ok.txt exist.

## Acceptance criteria

- [ ] ok.txt exists.

## Checks

- \`make test\`
`;

const git = (cwd: string, ...args: string[]) => {
  const r = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd });
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return r.stdout.toString();
};

const result = {
  type: "result",
  total_cost_usd: 0.1,
  usage: { input_tokens: 1, output_tokens: 1 },
};
const reply = (...steps: object[]) => [...steps, { event: result }];
const edit = (path: string, content: string) => ({ edit: { path, content } });

const verdict = (line: string, score: number, gap = "") => ({ line, score, gap });
const grade = (...verdicts: object[]) => [
  { event: { ...result, result: JSON.stringify({ verdicts }) } },
];
// The ticket has one criterion, c1, and no decided card, so the lines are c1 and the scope.
const PASS = grade(verdict("c1", 4), verdict("scope", 5));
const passing = Array.from({ length: 8 }, () => PASS);

const finding = (severity: string, impact = "the cost grows") => ({
  area: "design",
  severity,
  file: "ok.txt",
  line: 1,
  impact,
  fix: "split it",
});
const review = (...findings: object[]) => [
  { event: { ...result, result: JSON.stringify({ findings }) } },
];
const clean = Array.from({ length: 8 }, () => review());

function builder(
  replies: object[][],
  grader: object[][] = passing,
  reviewer: object[][] = clean,
  arbiter: object[][] = [],
) {
  writeFileSync(
    script,
    JSON.stringify({
      roles: {
        builder: { replies },
        grader: { replies: grader },
        reviewer: { replies: reviewer },
        arbiter: { replies: arbiter },
      },
    }),
  );
}

const launches = () =>
  readFileSync(`${script}.launches.jsonl`, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));

beforeEach(async () => {
  await loadBoardEventTypes();
  await loadEventTypes();
  work = realpathSync(mkdtempSync(join(tmpdir(), "werk-build-test-")));
  target = join(work, "target");
  mkdirSync(target);
  script = join(work, "script.json");
  git(target, "init", "--quiet", "-b", "main");
  writeFileSync(
    join(target, "Makefile"),
    "test:\n\t@test -f ok.txt || (echo NOT_OK_YET; exit 1)\n",
  );
  git(target, "add", "-A");
  git(target, "commit", "--quiet", "-m", "base");
  process.env.WERK_AGENT_SCRIPT = script;
  process.env.WERK_GIT_PAUSE_MS = "1";
});
afterEach(() => {
  delete process.env.WERK_AGENT_SCRIPT;
  delete process.env.WERK_GIT_PAUSE_MS;
  rmSync(work, { recursive: true, force: true });
});

async function setUp(withTarget = true) {
  const dir = join(project.dir, ".werk");
  const board = await openBoard(dir);
  if (withTarget) board.write([{ type: "target_set", path: target }]);
  board.write([{ type: "ticket_planned", id: "app/1", title: "Show the thing" }]);
  const tickets = join(dir, "plans", "app", "tickets");
  mkdirSync(tickets, { recursive: true });
  writeFileSync(join(tickets, "01-thing.md"), TICKET);
  writeFileSync(
    join(dir, "plans", "app", "spec.md"),
    "## User stories\n\n1. As a person, I want the thing\n",
  );
  return board;
}

const column = async () =>
  (await openBoard(join(project.dir, ".werk"))).read().board.tickets.get("app/1")?.column;
const branches = () => git(target, "branch", "--list", "werk-ticket/*").trim();
const worktrees = () => git(target, "worktree", "list").trim().split("\n");

describe("build", () => {
  test("a project with no target refuses to build and writes no build", async () => {
    const board = await setUp(false);
    const run = project.run(["build", "app/1"]);
    expect(run.code).toBe(1);
    expect(run.err).toContain("no target");
    expect(readFileSync(board.path, "utf8")).not.toContain("build_started");
  });

  test("a ticket with no make check ends broken, back in ready, and launches no builder", async () => {
    await setUp();
    const dir = join(project.dir, ".werk");
    writeFileSync(
      join(dir, "plans", "app", "tickets", "01-thing.md"),
      TICKET.replace("- `make test`\n", "- `bun test`\n"),
    );
    builder([reply(edit("ok.txt", "yes\n"))]);
    const run = project.run(["build", "app/1"]);
    expect(run.code).toBe(1);
    expect(run.out).toContain("the ticket names no make check");
    expect(await column()).toBe("ready");
    expect(branches()).toBe("");
  });

  test("a green build moves the ticket to merging, commits pass 1 and removes the worktree", async () => {
    await setUp();
    builder([reply(edit("ok.txt", "yes\n"))]);
    const run = project.run(["build", "app/1"]);
    expect(run.err).toBe("");
    expect(run.code).toBe(0);
    expect(await column()).toBe("merging");
    expect(branches()).toContain("werk-ticket/app/1");
    expect(git(target, "log", "--format=%s", "werk-ticket/app/1")).toContain(
      "werk build app/1: pass 1",
    );
    expect(git(target, "show", "werk-ticket/app/1:ok.txt")).toBe("yes\n");
    expect(worktrees()).toHaveLength(1);
    const board = foldBoard(readFileSync(join(project.dir, ".werk", "board.jsonl"), "utf8"));
    expect(board.setAside).toEqual([]);
    const [build] = Object.values(board.board.builds ?? {});
    expect(build).toMatchObject({ ticket: "app/1", cap: 5, passes: 1, ended: "green" });
    expect(board.board.tickets.get("app/1")?.reason).toContain("werk-ticket/app/1");
  });

  test("a file the agent left uncommitted is in the pass commit", async () => {
    await setUp();
    builder([reply(edit("ok.txt", "yes\n"), edit("notes/extra.txt", "left\n"))]);
    expect(project.run(["build", "app/1"]).code).toBe(0);
    expect(git(target, "show", "werk-ticket/app/1:notes/extra.txt")).toBe("left\n");
  });

  test("pass 2 gets the end of pass 1's failing check output in its brief", async () => {
    await setUp();
    builder([reply(), reply(edit("ok.txt", "yes\n"))]);
    const run = project.run(["build", "app/1"]);
    expect(run.code).toBe(0);
    const messages = launches().filter((l) => l.type === "message" && l.role === "builder");
    expect(messages).toHaveLength(2);
    expect(messages[0].text).toContain("Nothing is done yet");
    expect(messages[0].text.startsWith("/implement")).toBe(true);
    expect(messages[1].text).not.toContain("Nothing is done yet");
    expect(messages[1].text).toContain("NOT_OK_YET");
    expect(git(target, "log", "--format=%s", "werk-ticket/app/1")).toContain("pass 2");
    expect(await column()).toBe("merging");
  });

  test("a builder that never passes the check ends at the cap, with the ticket in ready and the reason", async () => {
    await setUp();
    builder([reply(), reply(), reply()]);
    const run = project.run(["build", "app/1", "--cap", "2"]);
    expect(run.code).toBe(1);
    expect(run.out).toContain("retry cap (2)");
    expect(launches().filter((l) => l.type === "launch")).toHaveLength(2);
    expect(await column()).toBe("ready");
    // A red check names itself as the gate, and its cause is the failure class.
    expect(passRecords()[0]).toMatchObject({
      result: "red",
      class: "code",
      gate: { kind: "check" },
    });
    const board = foldBoard(readFileSync(join(project.dir, ".werk", "board.jsonl"), "utf8")).board;
    expect(board.tickets.get("app/1")?.reason).toContain("retry cap (2)");
    expect(Object.values(board.builds ?? {})[0]).toMatchObject({ passes: 2, ended: "capped" });
    expect(branches()).toContain("werk-ticket/app/1");
    expect(worktrees()).toHaveLength(1);
  });

  test("the decision log holds the obligation before the builder launches, and the map shows no new card", async () => {
    await setUp();
    const before = foldLog(readFileSync(project.logPath, "utf8")).map.nodes.size;
    builder([
      reply({ run: { command: 'grep -c obligation_opened "$WERK_LOG"' } }, edit("ok.txt", "y")),
    ]);
    expect(project.run(["build", "app/1"]).code).toBe(0);
    const ran = launches().find((l) => l.type === "run");
    expect(ran.out.trim()).toBe("1");
    const folded = foldLog(readFileSync(project.logPath, "utf8"));
    expect(folded.setAside).toEqual([]);
    expect(folded.map.nodes.size).toBe(before);
    const [id, obligation] = Object.entries(folded.map.obligations ?? {})[0] ?? [];
    expect(id).toStartWith("build-");
    expect(obligation).toMatchObject({ ticket: "app/1", cards: ["a"] });
    expect(messageOf(launches())).toContain(id as string);
  });

  test("a decision pass 1 records is in pass 2's brief with every decided card, and closes the obligation", async () => {
    await setUp();
    for (const step of [
      ["add", "a", "--title", "Card A"],
      ["who", "a", "me"],
      ["kill", "a", "--form", "revisit"],
      ["status", "a", "decided"],
      ["accept", "a", "--actor", "you"],
    ]) {
      expect(project.run(step).code).toBe(0);
    }
    const decide =
      'werk decide app/1 --question Q --option "X — fine" --option "Y — worse" --chosen X --rule "Use X." --why safe --review "X hurts" --card a';
    builder([reply({ run: { command: decide } }), reply(edit("ok.txt", "y"))]);
    expect(project.run(["build", "app/1"]).code).toBe(0);
    const [first, second] = launches().filter((l) => l.type === "message" && l.role === "builder");
    expect(first.text).toContain("- #a — Card A");
    expect(first.text).not.toContain("app/1 d1");
    expect(second.text).toContain("app/1 d1: Use X.");
    const folded = foldLog(readFileSync(project.logPath, "utf8"));
    const [obligation] = Object.values(folded.map.obligations ?? {});
    expect(obligation?.closed?.how).toBe("decided");
  });

  test("a single build with one decision proposes its card when the build ends", async () => {
    await setUp();
    for (const step of [
      ["add", "a", "--title", "Card A"],
      ["who", "a", "me"],
      ["kill", "a", "--form", "revisit"],
      ["status", "a", "decided"],
      ["accept", "a", "--actor", "you"],
    ]) {
      expect(project.run(step).code).toBe(0);
    }
    const decide =
      'werk decide app/1 --question Q --option "X — fine" --option "Y — worse" --chosen X --rule "Use X." --why safe --review "X hurts" --card a';
    builder([reply({ run: { command: decide } }, edit("ok.txt", "y"))]);
    const built = project.run(["build", "app/1"]);
    expect(built.code).toBe(0);
    expect(built.out).toContain("proposed: #app-1-d1");
    const { nodes } = foldLog(readFileSync(project.logPath, "utf8")).map;
    expect(nodes.get("app-1-d1")).toMatchObject({ ghost: true, status: "decided", parent: "a" });
    expect(nodes.get("app-1-d1:opt0")?.title).toBe("Y");
  });

  test("a target with no main line breaks the build and moves the ticket back to ready", async () => {
    await setUp();
    git(target, "branch", "-m", "trunk");
    const run = project.run(["build", "app/1"]);
    expect(run.code).toBe(1);
    expect(await column()).toBe("ready");
    expect(run.err + run.out).toContain("no main line");
  });

  test("a ticket with no file in the plan folder is refused", async () => {
    await setUp();
    rmSync(join(project.dir, ".werk", "plans", "app", "tickets"), { recursive: true, force: true });
    const run = project.run(["build", "app/1"]);
    expect(run.code).toBe(1);
    expect(run.err).toContain("no ticket file");
  });
});

const graderMessages = () =>
  launches().filter((l) => l.type === "message" && l.role === "grader") as { text: string }[];
const builderMessages = () =>
  launches().filter((l) => l.type === "message" && l.role === "builder") as { text: string }[];
const passRecords = () =>
  boardText()
    .split("\n")
    .filter((l) => l.includes('"pass_recorded"'))
    .map((l) => JSON.parse(l));

describe("the grader", () => {
  test("a grader that fails a criterion fails the pass, and the next brief quotes the gap", async () => {
    await setUp();
    builder(
      [reply(edit("ok.txt", "yes\n")), reply(edit("ok.txt", "yes\n"))],
      [
        grade(verdict("c1", 2, "ok.txt holds no newline test in ok.test.ts"), verdict("scope", 5)),
        PASS,
      ],
    );
    expect(project.run(["build", "app/1"]).code).toBe(0);
    expect(builderMessages()).toHaveLength(2);
    expect(builderMessages()[1]?.text).toContain("ok.txt holds no newline test in ok.test.ts");
    const [first, second] = passRecords();
    expect(first).toMatchObject({
      result: "red",
      cause: "judge",
      gate: { kind: "grader", card: "c1" },
    });
    expect(first.grade.lines.find((l: { id: string }) => l.id === "c1")).toMatchObject({
      pass: false,
      score: 2,
    });
    expect(second.result).toBe("green");
  });

  test("the grader's prompt holds the ticket's What to build and its criterion", async () => {
    await setUp();
    builder([reply(edit("ok.txt", "yes\n"))]);
    expect(project.run(["build", "app/1"]).code).toBe(0);
    const [prompt] = graderMessages();
    expect(prompt?.text).toContain("## What to build\n\nMake ok.txt exist.");
    expect(prompt?.text).toContain("c1. ok.txt exists.");
    expect(prompt?.text).toContain("+yes");
    expect(launches().find((l) => l.type === "launch" && l.role === "grader")?.args).toContain(
      "--allowedTools",
    );
  });

  test("a grader that leaves one line out is asked again for that line only", async () => {
    await setUp();
    builder(
      [reply(edit("ok.txt", "yes\n"))],
      [grade(verdict("c1", 4)), grade(verdict("scope", 2, "extra.txt"))],
    );
    expect(project.run(["build", "app/1", "--cap", "1"]).code).toBe(1);
    const [first, again] = graderMessages();
    expect(first?.text).toContain("- scope (scope)");
    expect(first?.text).toContain("- c1 (delivery)");
    expect(again?.text).toContain("- scope (scope)");
    expect(again?.text).not.toContain("- c1 (delivery)");
    expect(passRecords()[0]).toMatchObject({ result: "red", cause: "judge" });
    expect(builderMessages()).toHaveLength(1);
  });

  test("a line still missing after the second ask is left out, and the pass is green on the rest", async () => {
    await setUp();
    builder([reply(edit("ok.txt", "yes\n"))], [grade(verdict("c1", 4)), grade()]);
    expect(project.run(["build", "app/1"]).code).toBe(0);
    expect(graderMessages()).toHaveLength(2);
    const [record] = passRecords();
    expect(record.result).toBe("green");
    expect(record.grade.missing).toEqual(["scope"]);
    expect(record.grade.lines.map((l: { id: string }) => l.id)).toEqual(["c1"]);
  });

  test("an unreadable grader answer fails the pass as a judge defect and costs no retry", async () => {
    await setUp();
    builder(
      [reply(edit("ok.txt", "yes\n")), reply()],
      [[{ event: { ...result, result: "I cannot say." } }], PASS],
    );
    const run = project.run(["build", "app/1", "--cap", "1"]);
    expect(run.code).toBe(0);
    const [first, second] = passRecords();
    expect(first).toMatchObject({
      result: "red",
      cause: "judge-defect",
      gate: { kind: "broken" },
    });
    expect(first.grade).toBeUndefined();
    expect(second.result).toBe("green");
    expect(builderMessages()[1]?.text).toContain("no readable");
  });

  test("the second grade of a build receives the first grade's failed lines, and a passed line fails only as a regression", async () => {
    await setUp();
    builder(
      [reply(edit("ok.txt", "yes\n")), reply(), reply()],
      [
        grade(verdict("c1", 1, "ok.txt is empty"), verdict("scope", 5)),
        grade(verdict("c1", 4), verdict("scope", 2, "a small detail that was there before")),
        grade(verdict("c1", 4), verdict("scope", 5)),
      ],
    );
    expect(project.run(["build", "app/1"]).code).toBe(0);
    const [, second] = graderMessages();
    expect(second?.text).toContain("- c1 failed (1): ok.txt is empty");
    expect(second?.text).toContain("- scope passed (5)");
    // Pass 2 scored a passed line low without flagging a regression, so it stays a pass.
    const records = passRecords();
    expect(records[1].result).toBe("green");
    expect(records).toHaveLength(2);
  });

  test("a later build of the ticket starts its first grade from the ticket's last grade", async () => {
    await setUp();
    builder(
      [reply(edit("ok.txt", "yes\n"))],
      [grade(verdict("c1", 2, "ok.txt is thin"), verdict("scope", 5))],
    );
    expect(project.run(["build", "app/1", "--cap", "1"]).code).toBe(1);
    // The fake picks a reply by the launch count of the role, which the first build already used.
    builder(
      [reply(edit("ok.txt", "yes\n")), reply()],
      [grade(verdict("c1", 2, "ok.txt is thin"), verdict("scope", 5)), PASS],
    );
    expect(project.run(["build", "app/1"]).code).toBe(0);
    expect(graderMessages()[1]?.text).toContain("- c1 failed (2): ok.txt is thin");
  });
});

const reviewerLaunches = () =>
  launches().filter((l) => l.type === "launch" && l.role === "reviewer");

describe("the reviewer", () => {
  test("a pass whose check is red starts no reviewer", async () => {
    await setUp();
    builder([reply()]);
    expect(project.run(["build", "app/1", "--cap", "1"]).code).toBe(1);
    expect(reviewerLaunches()).toHaveLength(0);
  });

  test("a pass whose grade is red starts no reviewer", async () => {
    await setUp();
    builder(
      [reply(edit("ok.txt", "yes\n"))],
      [grade(verdict("c1", 1, "empty"), verdict("scope", 5))],
    );
    expect(project.run(["build", "app/1", "--cap", "1"]).code).toBe(1);
    expect(reviewerLaunches()).toHaveLength(0);
  });

  test("a HIGH finding fails the pass, and the next brief holds it", async () => {
    await setUp();
    builder([reply(edit("ok.txt", "yes\n")), reply()], passing, [
      review(finding("HIGH", "the loop never ends")),
      review(),
    ]);
    expect(project.run(["build", "app/1"]).code).toBe(0);
    expect(builderMessages()[1]?.text).toContain("the loop never ends");
    const [first, second] = passRecords();
    expect(first).toMatchObject({
      result: "red",
      cause: "review",
      gate: { kind: "review", area: "design", severity: "HIGH" },
    });
    expect(first.review.findings[0]).toMatchObject({ severity: "HIGH", area: "design" });
    expect(second.result).toBe("green");
  });

  test("a MEDIUM finding is recorded on the pass, and the pass is green", async () => {
    await setUp();
    builder([reply(edit("ok.txt", "yes\n"))], passing, [review(finding("MEDIUM"))]);
    expect(project.run(["build", "app/1"]).code).toBe(0);
    const [record] = passRecords();
    expect(record.result).toBe("green");
    expect(record.review.findings).toHaveLength(1);
  });

  test("a finding with the severity urgent is recorded and does not block", async () => {
    await setUp();
    builder([reply(edit("ok.txt", "yes\n"))], passing, [review(finding("urgent"))]);
    expect(project.run(["build", "app/1"]).code).toBe(0);
    const [record] = passRecords();
    expect(record.result).toBe("green");
    expect(record.review.findings[0].severity).toBe("urgent");
  });

  test("two blocking reviews end the build green on the third green pass with no third reviewer", async () => {
    await setUp();
    builder([reply(edit("ok.txt", "yes\n")), reply(), reply()], passing, [
      review(finding("CRITICAL")),
      review(finding("HIGH")),
      review(finding("HIGH")),
    ]);
    expect(project.run(["build", "app/1"]).code).toBe(0);
    expect(reviewerLaunches()).toHaveLength(2);
    const records = passRecords();
    expect(records.map((r) => r.result)).toEqual(["red", "red", "green"]);
    expect(records[2].review).toBeUndefined();
  });

  test("the reviewer's launch record shows its role and the read-only tool list", async () => {
    await setUp();
    builder([reply(edit("ok.txt", "yes\n"))]);
    expect(project.run(["build", "app/1"]).code).toBe(0);
    const [launch] = reviewerLaunches();
    expect(launch.env.WERK_AGENT_ROLE).toBe("reviewer");
    expect(launch.args).toContain("--allowedTools");
    expect(launch.args.join(" ")).toContain("Bash(git diff:*)");
    expect(launch.args.join(" ")).not.toContain("Edit");
  });
});

const mainFile = join(import.meta.dirname, "..", "main.ts");
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Starts a build in the background and returns when it ends, with the time it took after `since`. */
function startBuild() {
  const proc = Bun.spawn([process.execPath, mainFile, "build", "app/1"], {
    cwd: project.dir,
    stdout: "pipe",
    stderr: "pipe",
  });
  return proc;
}

async function until(done: () => boolean, ms = 15000): Promise<void> {
  const end = Date.now() + ms;
  while (!done()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await wait(25);
  }
}

const boardText = () => readFileSync(join(project.dir, ".werk", "board.jsonl"), "utf8");
const archive = () =>
  expect(project.run(["ticket", "archive", "app/1", "--reason", "stop"]).code).toBe(0);

describe("an archive ends the build", () => {
  test("a ticket archived while its builder runs ends within two seconds, with no commit and no builder", async () => {
    await setUp();
    builder([[{ sleep: 60000 }]]);
    const proc = startBuild();
    await until(() => boardText().includes("session_started"));
    const pid = Number(/"session_started".*?"pid":(\d+)/s.exec(boardText())?.[1]);
    archive();
    const archivedAt = Date.now();
    await proc.exited;
    expect(Date.now() - archivedAt).toBeLessThan(2000);
    expect(() => process.kill(pid, 0)).toThrow();
    expect(git(target, "log", "--format=%s", "werk-ticket/app/1")).not.toContain("pass 1");
    expect(worktrees()).toHaveLength(1);
    const board = foldBoard(boardText());
    expect(board.setAside).toEqual([]);
    const ticket = board.board.tickets.get("app/1");
    expect(ticket).toMatchObject({ column: "building", archived: true });
    expect(Object.values(board.board.builds ?? {})[0]).toMatchObject({ ended: "archived" });
    expect(boardText()).toContain('"stoppedBy":"archive"');
  });

  test("a ticket archived while its checks run does not reach merging, though the checks pass", async () => {
    await setUp();
    const marker = join(work, "checking");
    writeFileSync(join(target, "Makefile"), `test:\n\t@touch ${marker}; sleep 2; test -f ok.txt\n`);
    git(target, "add", "-A");
    git(target, "commit", "--quiet", "-m", "slow check");
    builder([reply(edit("ok.txt", "yes\n"))]);
    const proc = startBuild();
    await until(() => existsSync(marker));
    archive();
    expect(await proc.exited).toBe(1);
    const board = foldBoard(boardText()).board;
    expect(board.tickets.get("app/1")).toMatchObject({ column: "building", archived: true });
    expect(Object.values(board.builds ?? {})[0]).toMatchObject({ ended: "archived" });
  });

  test("a new build after a restore starts with no failure from the stopped pass", async () => {
    const board = await setUp();
    builder([[{ sleep: 60000 }], reply(edit("ok.txt", "yes\n"))]);
    const proc = startBuild();
    await until(() => boardText().includes("session_started"));
    archive();
    await proc.exited;
    board.write([
      { type: "ticket_restored", id: "app/1" },
      { type: "ticket_moved", id: "app/1", to: "ready", reason: "again" },
    ]);
    expect(project.run(["build", "app/1"]).code).toBe(0);
    const messages = launches().filter((l) => l.type === "message" && l.role === "builder");
    expect(messages).toHaveLength(2);
    expect(messages[1].text).toContain("Nothing is done yet");
    expect(await column()).toBe("merging");
  });
});

describe("a build whose process died", () => {
  const buildsOf = () =>
    foldBoard(boardText()).board.builds as Record<string, { pid: number; ended?: string }>;

  test("a killed build is restarted under its build id, and the brief names the death", async () => {
    await setUp();
    builder([[{ sleep: 60000 }]]);
    const proc = startBuild();
    await until(() => boardText().includes("session_started"));
    proc.kill("SIGKILL");
    await proc.exited;
    // The script is read at each launch: the fresh pass gets a builder that finishes the work.
    builder([reply(edit("ok.txt", "yes\n"))]);
    const dir = join(project.dir, ".werk");
    const [id] = Object.keys(buildsOf());
    expect(await recoverDeadBuilds(dir)).toEqual([id as string]);
    await until(() => boardText().split("build_ended").length > 2);
    const text = boardText();
    expect(text.split('"type":"build_started"')).toHaveLength(3);
    expect(text).toContain('"result":"died"');
    const folded = foldBoard(text);
    expect(folded.setAside).toEqual([]);
    expect(Object.keys(folded.board.builds ?? {})).toEqual([id as string]);
    expect(folded.board.builds?.[id as string]).toMatchObject({ ended: "green", cap: 5 });
    const [dead, fresh] = folded.board.passLog ?? [];
    expect(dead).toMatchObject({ result: "red", class: "dead" });
    expect(fresh).toMatchObject({ result: "green", pass: 2 });
    const messages = launches().filter((l) => l.type === "message" && l.role === "builder");
    expect(messages.at(-1)?.text).toContain("process of the earlier build died");
    expect(await column()).toBe("merging");
  });

  test("a build whose process is alive is not touched at server start", async () => {
    await setUp();
    builder([[{ sleep: 60000 }]]);
    const proc = startBuild();
    await until(() => boardText().includes("session_started"));
    expect(await recoverDeadBuilds(join(project.dir, ".werk"))).toEqual([]);
    expect(Object.values(buildsOf())[0]?.ended).toBeUndefined();
    proc.kill("SIGKILL");
    await proc.exited;
  });
});

function messageOf(records: { type: string; text?: string }[]): string {
  return records.find((r) => r.type === "message")?.text ?? "";
}

describe("held-out steps", () => {
  const authorReply = (json: unknown) => [{ event: { ...result, result: JSON.stringify(json) } }];
  const STEP = "Given the thing\nWhen the user looks\nThen ok.txt shows";
  // The fake picks a reply by the launch count of the role, so a later session skips the earlier replies.
  const roles = (author: object[][]) =>
    writeFileSync(
      script,
      JSON.stringify({
        roles: {
          builder: { replies: [reply(edit("ok.txt", "yes\n"))] },
          grader: { replies: passing },
          "step-author": { replies: author },
        },
      }),
    );
  const stepsFile = () =>
    JSON.parse(readFileSync(join(project.dir, ".werk", "steps", "app-1.json"), "utf8")) as {
      steps: { id: string; text: string; cards: Record<string, number>; notRun?: string }[];
    };
  const card = (id: string) => ({ id, title: "Thing", why: "w", body: "", rejected: [] });
  const freshen = () =>
    freshenSteps({ mapDir: join(project.dir, ".werk"), ticketId: "app/1", card, run: "r1" });

  async function built() {
    await setUp();
    project.run(["add", "a", "--title", "Thing", "--why", "w", "--status", "open", "--who", "you"]);
    project.run(["accept", "a", "--actor", "you"]);
    roles([authorReply({ steps: [{ text: STEP, cards: ["a"] }] })]);
    expect(project.run(["build", "app/1"]).code).toBe(0);
  }

  test("a red held-out step fails the pass and reaches the next brief as text, and a second red step leaves the gate", async () => {
    await setUp();
    project.run(["add", "a", "--title", "Thing", "--why", "w", "--status", "open", "--who", "you"]);
    project.run(["accept", "a", "--actor", "you"]);
    writeFileSync(
      join(target, "Makefile"),
      "test:\n\t@test -f ok.txt || (echo NOT_OK_YET; exit 1)\ne2e:\n\t@bun $(E2E_ARGS)\n",
    );
    git(target, "add", "-A");
    git(target, "commit", "--quiet", "-m", "e2e target");
    const bound = [
      edit("held-out/s1.e2e.ts", "process.exit(1);\n"),
      {
        event: { ...result, result: JSON.stringify({ steps: [{ step: "s1", status: "bound" }] }) },
      },
    ];
    writeFileSync(
      script,
      JSON.stringify({
        roles: {
          builder: { replies: [reply(edit("ok.txt", "yes\n")), reply(edit("ok2.txt", "yes\n"))] },
          grader: { replies: passing },
          reviewer: { replies: clean },
          "step-author": { replies: [authorReply({ steps: [{ text: STEP, cards: ["a"] }] })] },
          binder: { replies: [bound, bound] },
        },
      }),
    );
    expect(project.run(["build", "app/1"]).code).toBe(0);
    const messages = launches().filter((l) => l.type === "message" && l.role === "builder");
    expect(messages).toHaveLength(2);
    expect(messages[0].text).not.toContain("the user looks");
    expect(messages[1].text).toContain("Given the thing\nWhen the user looks\nThen ok.txt shows");
    expect(messages[1].text).not.toContain("process.exit");
    const board = (await openBoard(join(project.dir, ".werk"))).read().board;
    expect(board.heldOut?.map((h) => [h.pass, h.steps[0]?.result])).toEqual([
      [1, "red"],
      [2, "red"],
    ]);
    expect(board.passLog?.map((p) => p.result)).toEqual(["red", "green"]);
    expect(stepsFile().steps[0]).toMatchObject({ left: expect.stringContaining("two passes") });
  });

  test("a build start launches a step author with no tools, and the stored steps hold the card's version", async () => {
    await built();
    const author = launches().filter((l) => l.type === "launch" && l.role === "step-author");
    expect(author).toHaveLength(1);
    expect(author[0].args).toContain("--tools");
    const { steps } = stepsFile();
    expect(steps).toHaveLength(1);
    expect(steps[0]?.text).toBe(STEP);
    expect(steps[0]?.cards.a).toBeGreaterThan(0);
  });

  test("the builder's brief holds none of the step text", async () => {
    await built();
    const builderMessages = launches().filter((l) => l.type === "message" && l.role === "builder");
    expect(builderMessages.length).toBeGreaterThan(0);
    for (const message of builderMessages) expect(message.text).not.toContain("the user looks");
  });

  test("a step author that fails to answer leaves the build green and stores no steps", async () => {
    await setUp();
    writeFileSync(
      script,
      JSON.stringify({
        roles: {
          builder: { replies: [reply(edit("ok.txt", "yes\n"))] },
          grader: { replies: passing },
        },
      }),
    );
    expect(project.run(["build", "app/1"]).code).toBe(0);
    expect(existsSync(join(project.dir, ".werk", "steps", "app-1.json"))).toBe(false);
  });

  test("a retitle of a source card sends the step back to the step author, which rewrites it at the new version", async () => {
    await built();
    const before = stepsFile().steps[0]?.cards.a as number;
    expect(project.run(["retitle", "a", "Other thing"]).code).toBe(0);
    roles([[], authorReply({ text: "Given the other thing\nThen it shows" })]);
    const file = await freshen();
    expect(file?.steps[0]?.text).toBe("Given the other thing\nThen it shows");
    expect(stepsFile().steps[0]?.cards.a).toBeGreaterThan(before);
    // A second run finds nothing stale and asks nobody.
    const asked = launches().length;
    await freshen();
    expect(launches()).toHaveLength(asked);
  });

  test("a step the author drops is gone from the stored steps", async () => {
    await built();
    project.run(["retitle", "a", "Other thing"]);
    roles([[], authorReply({ drop: true })]);
    await freshen();
    expect(stepsFile().steps).toEqual([]);
  });

  test("a step author that gives no answer leaves the stale step marked not run", async () => {
    await built();
    project.run(["retitle", "a", "Other thing"]);
    roles([[], []]);
    await freshen();
    const [step] = stepsFile().steps;
    expect(step?.text).toBe(STEP);
    expect(step?.notRun).toContain("step author");
  });
});

describe("the failure class and the cap", () => {
  const RESOURCE_MAKEFILE =
    'test:\n\t@test -f ok.txt || (echo "fork: Resource temporarily unavailable"; exit 1)\n';
  const commitMakefile = (text: string) => {
    writeFileSync(join(target, "Makefile"), text);
    git(target, "add", "-A");
    git(target, "commit", "--quiet", "-m", "makefile");
  };
  const records = async () =>
    (await openBoard(join(project.dir, ".werk"))).read().board.passLog ?? [];

  test("a pass whose output names a resource error is free, so the cap of 1 still allows a second pass", async () => {
    commitMakefile(RESOURCE_MAKEFILE);
    await setUp();
    builder([reply(), reply(edit("ok.txt", "yes\n"))]);
    const run = project.run(["build", "app/1", "--cap", "1"]);
    expect(run.code).toBe(0);
    expect((await records())[0]).toMatchObject({ result: "red", class: "env" });
  });

  test("six free passes in a row end the build with the free-pass ceiling", async () => {
    commitMakefile(RESOURCE_MAKEFILE);
    await setUp();
    builder(Array.from({ length: 8 }, () => reply()));
    const run = project.run(["build", "app/1", "--cap", "5"]);
    expect(run.code).toBe(1);
    expect(run.out).toContain("free-pass ceiling");
    expect(launches().filter((l) => l.type === "launch" && l.role === "builder")).toHaveLength(6);
  });

  test("a pass that repeats the tree and the red check is warned once, and the next repeat ends the build", async () => {
    await setUp();
    builder(Array.from({ length: 6 }, () => reply()));
    const run = project.run(["build", "app/1", "--cap", "5"]);
    expect(run.code).toBe(1);
    expect(run.out).toContain("no progress");
    const messages = launches().filter((l) => l.type === "message" && l.role === "builder");
    expect(messages).toHaveLength(3);
    expect(messages[1].text).not.toContain("repeats an earlier pass");
    expect(messages[2].text).toContain("repeats an earlier pass");
    const passes = await records();
    expect(passes.map((p) => p.class)).toEqual(["code", "code", "code"]);
    expect(passes[0]?.fingerprint?.tree).toBe(passes[1]?.fingerprint?.tree as string);
  });

  test("passes counted in an earlier build count in the next build of the ticket", async () => {
    await setUp();
    builder([
      reply(edit("a.txt", "1\n")),
      reply(edit("a.txt", "2\n")),
      reply(edit("a.txt", "3\n")),
    ]);
    expect(project.run(["build", "app/1", "--cap", "2"]).code).toBe(1);
    const run = project.run(["build", "app/1", "--cap", "3"]);
    expect(run.code).toBe(1);
    expect(run.out).toContain("after 1 pass(es)");
    expect(run.out).toContain("retry cap (3)");
  });
});

const answer = (data: object) => [{ event: { ...result, result: JSON.stringify(data) } }];
const SORT = {
  question: "How is the list sorted?",
  options: [
    { label: "by date", why: "newest first" },
    { label: "by name", why: "stable", recommended: true },
  ],
};
const needsDecision = grade(
  { ...verdict("c1", 2, "no card says the sort order"), decision: SORT },
  verdict("scope", 5),
);
// Once card a exists, the grader has a line for it and for every decided parent above it.
const cardVerdicts = () =>
  closureCards(foldLog(readFileSync(project.logPath, "utf8")).map, ["a"]).map((card) =>
    verdict(`card:${card.id}`, 5),
  );
const needsDecisionWithCards = () =>
  grade(
    { ...verdict("c1", 2, "no card says the sort order"), decision: SORT },
    ...cardVerdicts(),
    verdict("scope", 5),
  );
const passWithCards = () => grade(verdict("c1", 4), ...cardVerdicts(), verdict("scope", 5));
const decidedByName = answer({
  verdict: "decided",
  chosen: "by name",
  rule: "Sort the list by name.",
  why: "the recommended option",
  review: "a person wants dates",
  refines: "a",
});
// The ticket cites card a, so the grader has a line for it once the card exists.
const addCardA = () => {
  for (const step of [
    ["add", "a", "--title", "Card A"],
    ["who", "a", "me"],
    ["kill", "a", "--form", "revisit"],
    ["status", "a", "decided"],
    ["accept", "a", "--actor", "you"],
  ]) {
    expect(project.run(step).code).toBe(0);
  }
};
const arbiterSteps = () =>
  boardText()
    .split("\n")
    .concat(readFileSync(join(project.dir, ".werk", "pipeline.jsonl"), "utf8").split("\n"))
    .filter((l) => l.includes('"step":"arbiter"') && l.includes("step_started"))
    .map((l) => JSON.parse(l));
const boardEvents = (type: string) =>
  boardText()
    .split("\n")
    .filter((l) => l.includes(`"type":"${type}"`))
    .map((l) => JSON.parse(l));
const arbiterLaunches = () => launches().filter((l) => l.type === "launch" && l.role === "arbiter");
const causeCommand = (cause: string, line = "c1") =>
  `werk cause app/1 --cause "${cause}" --line ${line} --reason "the card allows it"`;

describe("the arbiter", () => {
  test("a gap that needs a decision starts the arbiter, the next brief holds its decision, and no cap is spent", async () => {
    await setUp();
    addCardA();
    builder(
      [reply(edit("ok.txt", "yes\n")), reply()],
      [needsDecisionWithCards(), passWithCards()],
      clean,
      [decidedByName],
    );
    const run = project.run(["build", "app/1", "--cap", "1"]);
    expect(run.code).toBe(0);
    expect(builderMessages()[1]?.text).toContain("app/1 d1: Sort the list by name.");
    expect(builderMessages()[1]?.text).toContain("The arbiter answered");
    const [first] = passRecords();
    expect(first).toMatchObject({ result: "red", class: "person-gap" });
    expect(arbiterSteps().map((s) => s.cause)).toEqual(["gap"]);
    expect(boardEvents("decision_recorded")[0]).toMatchObject({ chosen: 1, actor: "arbiter" });
  });

  test("an arbiter that finds no option to rank ends the build and keeps the question on the board", async () => {
    await setUp();
    builder([reply(edit("ok.txt", "yes\n"))], [needsDecision], clean, [
      answer({ verdict: "blocked", reason: "the choice needs an account that does not exist" }),
    ]);
    const run = project.run(["build", "app/1"]);
    expect(run.code).toBe(1);
    expect(run.out).toContain("no option can be ranked");
    expect(builderMessages()).toHaveLength(1);
    expect(await column()).toBe("ready");
    expect(boardEvents("question_kept")[0]).toMatchObject({
      question: SORT.question,
      reason: "the choice needs an account that does not exist",
    });
    expect(boardEvents("build_ended")[0]).toMatchObject({ result: "question" });
  });

  test("an arbiter that cannot answer twice leaves the first named option standing", async () => {
    await setUp();
    addCardA();
    builder(
      [reply(edit("ok.txt", "yes\n")), reply()],
      [needsDecisionWithCards(), passWithCards()],
      clean,
      [answer({ verdict: "decided", chosen: "by size" }), answer({ nonsense: true })],
    );
    expect(project.run(["build", "app/1"]).code).toBe(0);
    expect(arbiterLaunches()).toHaveLength(2);
    expect(boardEvents("decision_recorded")[0]).toMatchObject({ chosen: 0 });
  });

  test("a finding disputed twice and waived does not fail the next pass", async () => {
    await setUp();
    const stillFails = grade(verdict("c1", 2, "no newline test"), verdict("scope", 5));
    builder(
      [reply(edit("ok.txt", "yes\n")), reply({ run: { command: causeCommand("false finding") } })],
      [stillFails, stillFails],
      clean,
      [answer({ ruling: "waive", reason: "the criterion asks for no such test" })],
    );
    const run = project.run(["build", "app/1", "--cap", "2"]);
    expect(run.code).toBe(0);
    expect(arbiterSteps().map((s) => s.cause)).toEqual(["dispute"]);
    expect(boardEvents("ruling_recorded")[0]).toMatchObject({ line: "c1", ruling: "waive" });
    const [, second] = passRecords();
    expect(second.result).toBe("green");
    expect(second.grade.lines.find((l: { id: string }) => l.id === "c1")).toMatchObject({
      pass: true,
    });
  });

  test("an upheld finding stays, and the next pass is told so", async () => {
    await setUp();
    const stillFails = grade(verdict("c1", 2, "no newline test"), verdict("scope", 5));
    builder(
      [
        reply(edit("ok.txt", "yes\n")),
        reply({ run: { command: causeCommand("false finding") } }),
        reply(),
      ],
      [stillFails, stillFails, PASS],
      clean,
      [answer({ ruling: "uphold", reason: "the grader reads the criterion right" })],
    );
    expect(project.run(["build", "app/1", "--cap", "3"]).code).toBe(0);
    expect(builderMessages()[2]?.text).toContain("The arbiter upheld this finding");
    expect(arbiterLaunches()).toHaveLength(1);
  });

  test("a finding the grader fails once after the dispute, with no earlier failure, goes to no arbiter", async () => {
    await setUp();
    builder(
      [reply(edit("ok.txt", "yes\n")), reply({ run: { command: causeCommand("false finding") } })],
      [PASS, PASS],
    );
    expect(project.run(["build", "app/1"]).code).toBe(0);
    expect(arbiterLaunches()).toHaveLength(0);
  });

  test("findings in one area on two passes in a row make the next pass a decision pass", async () => {
    await setUp();
    const fails = grade(verdict("c1", 2, "still wrong"), verdict("scope", 5));
    builder(
      [reply(edit("ok.txt", "1\n")), reply(edit("a.txt", "2\n")), reply(edit("a.txt", "3\n"))],
      [fails, fails, PASS],
    );
    expect(project.run(["build", "app/1", "--cap", "4"]).code).toBe(0);
    const [first, second, third] = builderMessages();
    expect(first?.text).not.toContain("decision pass");
    expect(second?.text).not.toContain("This is a decision pass");
    expect(third?.text).toContain("This is a decision pass");
  });

  test("a pass whose last failure was named a spec gap is followed by a decision pass", async () => {
    await setUp();
    builder([
      reply(),
      reply({ run: { command: causeCommand("spec gap") } }),
      reply(edit("ok.txt", "y\n")),
    ]);
    expect(project.run(["build", "app/1", "--cap", "4"]).code).toBe(0);
    expect(builderMessages()[2]?.text).toContain("This is a decision pass");
    expect(builderMessages()[1]?.text).not.toContain("This is a decision pass");
  });
});

describe("small grader gaps on the last counted pass", () => {
  const decideCardA = () => {
    for (const step of [
      ["add", "a", "--title", "Card A"],
      ["who", "a", "me"],
      ["kill", "a", "--form", "revisit"],
      ["status", "a", "decided"],
      ["accept", "a", "--actor", "you"],
    ]) {
      expect(project.run(step).code).toBe(0);
    }
  };
  const small = grade(
    verdict("c1", 4),
    verdict("card:a", 2, "server/pipeline/grade.ts line 3 does it differently"),
    verdict("card:what", 4),
    verdict("scope", 5),
  );
  const thin = grade(
    verdict("c1", 2, "ok.txt is thin"),
    verdict("card:a", 4),
    verdict("card:what", 4),
    verdict("scope", 5),
  );
  const bothFail = grade(
    verdict("c1", 2, "ok.txt is thin"),
    verdict("card:a", 2, "the card is bent"),
    verdict("card:what", 4),
    verdict("scope", 5),
  );
  const allPass = grade(
    verdict("c1", 4),
    verdict("card:a", 4),
    verdict("card:what", 4),
    verdict("scope", 5),
  );
  const edits = [reply(edit("ok.txt", "yes\n")), reply(edit("ok.txt", "yes\n"))];
  const boardNow = async () => (await openBoard(join(project.dir, ".werk"))).read().board;

  test("with a cap of 2, a second pass that fails only a small gap merges and files a follow-up", async () => {
    await setUp();
    decideCardA();
    builder(edits, [bothFail, small]);
    const run = project.run(["build", "app/1", "--cap", "2"]);
    expect(run.out + run.err).toContain("green");
    expect(run.code).toBe(0);
    expect(await column()).toBe("merging");
    const board = await boardNow();
    const filed = board.tickets.get("app/2");
    expect(filed).toMatchObject({ column: "blocked", blockedBy: ["app/1"], source: "app/1" });
    const text = readFileSync(
      join(project.dir, ".werk", "plans", "app", "tickets", "02-follow-up-of-1.md"),
      "utf8",
    );
    expect(text).toContain("cites: a\n");
    expect(text).toContain("blocked_by: 1\n");
    expect(text).toContain("does it differently");
    expect(text).toContain("**grade.ts**");
    expect(text).not.toContain("server/pipeline");
  });

  test("a small gap before the last counted pass fails the pass", async () => {
    await setUp();
    decideCardA();
    builder(edits, [small, allPass]);
    expect(project.run(["build", "app/1", "--cap", "3"]).code).toBe(0);
    expect(passRecords()[0]).toMatchObject({ result: "red", cause: "judge" });
    expect((await boardNow()).tickets.has("app/2")).toBe(false);
  });

  test("a last pass that fails an acceptance criterion stays red", async () => {
    await setUp();
    decideCardA();
    builder(edits, [thin, thin]);
    expect(project.run(["build", "app/1", "--cap", "2"]).code).toBe(1);
    expect(await column()).toBe("ready");
    expect((await boardNow()).tickets.has("app/2")).toBe(false);
  });
});
