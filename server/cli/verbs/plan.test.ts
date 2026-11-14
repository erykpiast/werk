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
const writer = (
  spec: string | undefined,
  answers: unknown[] | undefined,
  extra: object[] = [],
) => ({
  roles: {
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

  test("the help lists the plan verb with its flags", () => {
    const help = project.run(["help"]).out;
    expect(help).toContain("plan");
    expect(help).toContain("--timeout");
    expect(help).toContain("--silence");
  });
});
