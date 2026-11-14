// The named behaviours of the run verb, at the command line with the scripted fake agent.
// See #how-pipeline-seam, #build-merge, #build-parallel and #build-stuck-park.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freshProject } from "../../../test/project";
import { type BoardState, foldBoard } from "../../board/fold";
import { loadBoardEventTypes } from "../../board/load-events";
import { openBoard } from "../../board/store";
import { loadEventTypes } from "../../map/load-events";
import { openStore } from "../../map/store";
import { DIGEST_TITLES } from "../../pipeline/run-digest";
import { startRun } from "../../pipeline/run-loop";

const project = freshProject();
const mainFile = join(import.meta.dirname, "..", "main.ts");
let target: string;
let script: string;
let work: string;

const ticketText = (
  opts: { touches?: string; blockedBy?: string; check?: string } = {},
) => `title: A ticket
cites: a
blocked_by: ${opts.blockedBy ?? ""}
stories: 1
touches: ${opts.touches ?? ""}

## What to build

Make a text file exist.

## Acceptance criteria

- [ ] A text file exists.

## Checks

- \`make ${opts.check ?? "test"}\`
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
const verdict = (line: string, score: number) => ({ line, score, gap: "" });
const judged = (payload: object) => [{ event: { ...result, result: JSON.stringify(payload) } }];
const many = <T>(item: T) => Array.from({ length: 12 }, () => item);

/** A builder that makes a text file named for its own worktree, so two builds never add the same file. */
const makesFile = reply({ run: { command: 'touch "$(basename "$PWD").txt"' } });

function agents(builderReply: object[]) {
  writeFileSync(
    script,
    JSON.stringify({
      roles: {
        builder: { replies: many(builderReply) },
        grader: { replies: many(judged({ verdicts: [verdict("c1", 4), verdict("scope", 5)] })) },
        reviewer: { replies: many(judged({ findings: [] })) },
      },
    }),
  );
}

beforeEach(async () => {
  await loadBoardEventTypes();
  await loadEventTypes();
  work = realpathSync(mkdtempSync(join(tmpdir(), "werk-run-test-")));
  target = join(work, "target");
  mkdirSync(target);
  script = join(work, "script.json");
  git(target, "init", "--quiet", "-b", "main");
  writeFileSync(
    join(target, "Makefile"),
    "test:\n\t@ls *.txt >/dev/null 2>&1 || (echo NOT_OK_YET; exit 1)\nstuck:\n\t@echo STUCK; exit 1\n",
  );
  git(target, "add", "-A");
  git(target, "commit", "--quiet", "-m", "base");
  process.env.WERK_AGENT_SCRIPT = script;
  process.env.WERK_GIT_PAUSE_MS = "1";
});
afterEach(() => {
  delete process.env.WERK_AGENT_SCRIPT;
  delete process.env.WERK_GIT_PAUSE_MS;
  delete process.env.WERK_BUILD_PARALLEL;
  delete process.env.WERK_FREE_PASS_LIMIT;
  rmSync(work, { recursive: true, force: true });
});

type Planned = { n: number; text: string; blockedBy?: number[] };

async function setUp(tickets: Planned[]) {
  const dir = join(project.dir, ".werk");
  const board = await openBoard(dir);
  board.write([{ type: "target_set", path: target }]);
  const folder = join(dir, "plans", "app", "tickets");
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(dir, "plans", "app", "spec.md"),
    "## User stories\n\n1. As a person, I want it\n",
  );
  for (const t of tickets) {
    const blockers = (t.blockedBy ?? []).map((b) => `app/${b}`);
    board.write([
      { type: "ticket_planned", id: `app/${t.n}`, title: "A ticket", blocked_by: blockers },
      ...(blockers.length === 0
        ? []
        : [
            {
              type: "ticket_moved",
              id: `app/${t.n}`,
              to: "blocked",
              reason: `waits on ${blockers.join(", ")}`,
            },
          ]),
    ]);
    writeFileSync(join(folder, `0${t.n}-ticket.md`), t.text);
  }
  return board;
}

const folded = async () => (await openBoard(join(project.dir, ".werk"))).read().board;
const column = async (id: string) => (await folded()).tickets.get(id)?.column;
const merged = () => git(target, "branch", "--merged", "main", "--list", "werk-ticket/*");
const events = () =>
  readFileSync(join(project.dir, ".werk", "board.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>);

describe("run", () => {
  test("a project with no target, or a subtree with no ticket, refuses and writes no run", async () => {
    const board = await setUp([]);
    expect(project.run(["run", "app"]).err).toContain("no ticket of app");
    const dir = join(project.dir, ".werk");
    const bare = await openBoard(dir);
    expect(bare.read().board.runs).toBeUndefined();
    expect(readFileSync(board.path, "utf8")).not.toContain("run_started");
  });

  test("two independent tickets with passing builders both end done on the main line", async () => {
    await setUp([
      { n: 1, text: ticketText({ touches: "alpha" }) },
      { n: 2, text: ticketText({ touches: "beta" }) },
    ]);
    agents(makesFile);
    const run = project.run(["run", "app"]);
    expect(run.err).toBe("");
    expect(run.code).toBe(0);
    expect(await column("app/1")).toBe("done");
    expect(await column("app/2")).toBe("done");
    expect(merged()).toContain("werk-ticket/app/1");
    expect(merged()).toContain("werk-ticket/app/2");
    expect(git(target, "ls-files", "--", "*.txt").trim().split("\n")).toHaveLength(2);
    const log = events();
    expect(log.filter((e) => e.type === "ticket_merged")).toHaveLength(2);
    expect(
      foldBoard(readFileSync(join(project.dir, ".werk", "board.jsonl"), "utf8")).setAside,
    ).toEqual([]);
    // The run ends by opening G2 on a digest whose sections keep the stated order. See #build-run-digest.
    const gates = events().filter((e) => e.type === "gate_opened");
    expect(gates).toHaveLength(1);
    expect(gates[0]).toMatchObject({ gate: "G2", subtree: "app" });
    const digest = (gates[0]?.sections ?? []) as { title: string; lines: string[] }[];
    const sections = digest.map((x) => x.title);
    expect(sections).toEqual([...DIGEST_TITLES]);
    const text = digest.flatMap((x) => x.lines);
    expect(text).toContain("arbiter: 0 starts (gap 0, dispute 0)");
    expect(text.some((line) => line.startsWith("app/1: 1 pass, $"))).toBe(true);
    expect(run.out).toContain("main line red: 0 of 0 checks (base 0 of 0, held-out 0 of 0)");
  });

  test("the run started event names the run's process and stamp, and the run ended event its end", async () => {
    await setUp([{ n: 1, text: ticketText() }]);
    agents(makesFile);
    const proc = Bun.spawn([process.execPath, mainFile, "run", "app"], {
      cwd: project.dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(await proc.exited).toBe(0);
    const started = events().find((e) => e.type === "run_started") as Record<string, unknown>;
    expect(started.pid).toBe(proc.pid);
    expect(started.subtree).toBe("app");
    expect((started.stamp as { commit: string }).commit).not.toBe("");
    const ended = events().find((e) => e.type === "run_ended");
    expect(ended).toMatchObject({ run: started.run, how: "finished" });
  });

  test("a ticket whose builder never goes green parks, its dependant waits, an independent one merges", async () => {
    await setUp([
      { n: 1, text: ticketText({ check: "stuck", touches: "one" }) },
      { n: 2, text: ticketText({ touches: "two" }), blockedBy: [1] },
      { n: 3, text: ticketText({ touches: "three" }) },
    ]);
    agents(makesFile);
    const run = project.run(["run", "app", "--cap", "1"]);
    expect(run.code).toBe(1);
    const board = await folded();
    expect(board.tickets.get("app/1")).toMatchObject({ column: "blocked" });
    expect(board.tickets.get("app/1")?.reason).toStartWith("stuck:");
    expect(await column("app/2")).toBe("blocked");
    expect(await column("app/3")).toBe("done");
    expect(run.out).toContain("parked: app/1");
    expect(run.out).toContain("waiting on a parked ticket: app/2");
    // The digest lists the parked ticket with its reason and the ticket that waits on it.
    const gate = events().find((e) => e.type === "gate_opened") as {
      sections: { title: string; lines: string[] }[];
    };
    const parkedLines = gate.sections.find((x) => x.title === "Parked tickets")?.lines ?? [];
    expect(parkedLines).toHaveLength(1);
    expect(parkedLines[0]).toStartWith("app/1: ");
    expect(parkedLines[0]).toEndWith("waiting on it: app/2");
    const endedStuck = events().find((e) => e.type === "run_ended") as Record<string, unknown>;
    expect((endedStuck.parked as { id: string }[]).map((p) => p.id)).toEqual(["app/1"]);
    expect(endedStuck.waiting).toEqual(["app/2"]);
    expect(merged()).toContain("werk-ticket/app/3");
    expect(merged()).not.toContain("werk-ticket/app/1");
  });

  test("a blocked ticket goes to ready when its blocker has merged, and then builds", async () => {
    await setUp([
      { n: 1, text: ticketText({ touches: "one" }) },
      { n: 2, text: ticketText({ touches: "two" }), blockedBy: [1] },
    ]);
    agents(makesFile);
    expect(project.run(["run", "app"]).code).toBe(0);
    expect(await column("app/2")).toBe("done");
    const log = events();
    const releases = log.filter(
      (e) => e.type === "ticket_moved" && e.id === "app/2" && e.to === "ready",
    );
    expect(releases).toHaveLength(1);
  });

  test("a main line moved by hand during a merge is not overwritten, and the ticket goes back to building", async () => {
    writeFileSync(
      join(target, "Makefile"),
      [
        "test:",
        "\t@ls *.txt >/dev/null 2>&1 || (echo NOT_OK_YET; exit 1)",
        // Only the check inside the temporary merge worktree moves the main line, once.
        `\t@case "$$(basename "$$PWD")" in werk-heldout-*) if [ ! -f ${work}/moved ]; then touch ${work}/moved; git -c user.name=t -c user.email=t@t -C ${target} commit --quiet --allow-empty -m by-hand; fi;; esac`,
        "",
      ].join("\n"),
    );
    git(target, "commit", "--quiet", "-am", "make test move the main line once");
    await setUp([{ n: 1, text: ticketText() }]);
    agents(makesFile);
    const run = project.run(["run", "app"]);
    expect(run.err).toBe("");
    const back = events().filter((e) => e.type === "ticket_moved" && e.to === "building");
    expect(back.some((e) => String(e.reason).includes("main line moved"))).toBe(true);
    expect(git(target, "log", "--format=%s", "main")).toContain("by-hand");
    expect(await column("app/1")).toBe("done");
  });

  test("a loop stopped by a signal leaves nothing in building or merging, and the next run builds that ticket first", async () => {
    process.env.WERK_BUILD_PARALLEL = "1";
    await setUp([
      { n: 1, text: ticketText({ touches: "one" }) },
      { n: 2, text: ticketText({ touches: "two" }) },
    ]);
    agents([{ sleep: 60000 }]);
    const proc = Bun.spawn([process.execPath, mainFile, "run", "app"], {
      cwd: project.dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    const until = async (ok: (b: BoardState) => boolean) => {
      for (let i = 0; i < 300; i += 1) {
        if (ok(await folded())) return;
        await Bun.sleep(50);
      }
      throw new Error("the board never reached the state");
    };
    await until((b) => b.tickets.get("app/1")?.column === "building" && b.sessions !== undefined);
    proc.kill("SIGTERM");
    await proc.exited;

    const after = await folded();
    for (const ticket of after.tickets.values()) {
      expect(["building", "merging"]).not.toContain(ticket.column);
    }
    expect(after.tickets.get("app/1")?.reason).toStartWith("run stopped:");
    expect(Object.values(after.runs ?? {})[0]).toMatchObject({
      ended: "stopped",
      reason: "stopped by a person",
    });

    // Put the stopped ticket behind the other, so only its stop reason can send it first.
    const board = await openBoard(join(project.dir, ".werk"));
    board.write([{ type: "ticket_reordered", id: "app/2", position: 0 }]);
    agents(makesFile);
    expect(project.run(["run", "app"]).code).toBe(0);
    const starts = events().filter((e) => e.type === "build_started");
    expect(starts[1]?.id).toBe("app/1");
    expect(await column("app/1")).toBe("done");
    expect(await column("app/2")).toBe("done");
  });
});

describe("the budget, the watchdog and the main line", () => {
  test("a run with a budget below its first build's cost starts no second build, and the build in flight merges", async () => {
    process.env.WERK_BUILD_PARALLEL = "1";
    await setUp([
      { n: 1, text: ticketText({ touches: "one" }) },
      { n: 2, text: ticketText({ touches: "two" }) },
    ]);
    agents(makesFile);
    const run = project.run(["run", "app", "--budget", "0.01"]);
    expect(run.err).toBe("");
    expect(run.out).toContain("finished: budget:");
    expect(await column("app/1")).toBe("done");
    expect(await column("app/2")).toBe("ready");
    expect(events().filter((e) => e.type === "build_started")).toHaveLength(1);
    const ended = events().find((e) => e.type === "run_ended") as Record<string, unknown>;
    expect(String(ended.reason)).toStartWith("budget:");
    expect(ended.unbuilt).toEqual(["app/2"]);
    expect(run.out).toContain("not built: app/2");
  });

  test("a budget that is not a number is refused", async () => {
    await setUp([{ n: 1, text: ticketText() }]);
    expect(project.run(["run", "app", "--budget", "lots"]).err).toContain("--budget");
  });

  test("a target whose main line was deleted stops the run", async () => {
    await setUp([{ n: 1, text: ticketText() }]);
    agents(makesFile);
    git(target, "branch", "-m", "main", "elsewhere");
    const run = project.run(["run", "app"]);
    expect(run.code).toBe(1);
    expect(run.out).toContain("failed: the target");
    expect(run.out).toContain("no main line");
    expect(events().filter((e) => e.type === "build_started")).toHaveLength(0);
  });

  test("builds that end at the free-pass ceiling wait for a healthy machine, and the third parks the ticket", async () => {
    writeFileSync(
      join(target, "Makefile"),
      'test:\n\t@echo "fork: Resource temporarily unavailable"; exit 1\n',
    );
    git(target, "commit", "--quiet", "-am", "resource failure");
    // Two free passes reach the ceiling, so three builds stay well inside the run's time limit under load.
    process.env.WERK_FREE_PASS_LIMIT = "2";
    await setUp([{ n: 1, text: ticketText() }]);
    writeFileSync(
      script,
      JSON.stringify({
        roles: { builder: { replies: Array.from({ length: 40 }, () => reply()) } },
      }),
    );
    let reads = 0;
    const machine = async () => {
      reads += 1;
      const busy = reads <= 2;
      return { load1: busy ? 99 : 0, cpus: 4, processes: 10 };
    };
    const dir = join(project.dir, ".werk");
    const handle = startRun({
      subtree: "app",
      target,
      cap: 5,
      parallel: 1,
      map: await openStore(dir),
      machine,
      healthPollMs: 5,
    });
    const result = await handle.done;
    expect(reads).toBeGreaterThanOrEqual(3);
    const builds = events().filter((e) => e.type === "build_ended");
    expect(builds).toHaveLength(3);
    expect(builds.every((e) => e.result === "capped")).toBe(true);
    const board = await folded();
    expect(board.tickets.get("app/1")?.column).toBe("blocked");
    expect(board.tickets.get("app/1")?.reason).toStartWith("stuck:");
    expect(result.parked.map((p) => p.id)).toEqual(["app/1"]);
  });

  test("a run that ends with a proposed card launches one review that lists it, and the digest prints its groups", async () => {
    for (const id of ["a", "b"]) {
      await project.call(["add", id, "--title", id.toUpperCase()]);
      await project.call(["who", id, "me"]);
      await project.call(["kill", id, "--form", "revisit"]);
      await project.call(["status", id, "decided"]);
      await project.call(["accept", id, "--actor", "you"]);
    }
    const board = await setUp([{ n: 1, text: ticketText() }]);
    board.write([
      {
        type: "decision_recorded",
        id: "app/1",
        question: "Q?",
        options: [{ label: "Lose", why: "worse" }, { label: "Win" }],
        chosen: 1,
        rule: "Win.",
        why: "Safer.",
        review: "A ticket needs more.",
        refines: "a",
        basis: [{ card: "b", why: "takes B's shape" }],
      },
    ]);
    const groups = [
      { theme: "Wins", cards: [{ id: "app-1-d1", sentence: "Fine.", action: "kept" }] },
    ];
    const text = JSON.stringify({ groups });
    writeFileSync(
      script,
      JSON.stringify({
        roles: {
          builder: { replies: many(makesFile) },
          grader: { replies: many(judged({ verdicts: [verdict("c1", 4), verdict("scope", 5)] })) },
          reviewer: { replies: many(judged({ findings: [] })) },
          "run-review": { replies: [[{ event: { ...result, result: text } }]] },
        },
      }),
    );
    const run = project.run(["run", "app"]);
    expect(run.out).toContain("Wins:");
    expect(run.out).toContain("#app-1-d1 (kept): Fine.");
    const launched = readFileSync(`${script}.launches.jsonl`, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { type: string; role: string });
    expect(launched.filter((l) => l.type === "launch" && l.role === "run-review")).toHaveLength(1);
    expect(readFileSync(`${script}.launches.jsonl`, "utf8")).toContain("#app-1-d1 — Win.");
  });

  test("a run with no proposed card starts no review", async () => {
    await setUp([{ n: 1, text: ticketText() }]);
    agents(makesFile);
    expect(project.run(["run", "app"]).code).toBe(0);
    expect(readFileSync(`${script}.launches.jsonl`, "utf8")).not.toContain("run-review");
  });
});
