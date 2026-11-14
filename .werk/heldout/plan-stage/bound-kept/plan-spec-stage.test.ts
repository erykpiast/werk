// Held-out tests of plan-stage/10: the plan verb with the spec stage, at the command line with the scripted fake agent.
import { afterAll, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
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

const result = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };
const SPEC = "## User stories\n\n1. As a person, I want the thing\n";
const ANSWER = (id: string) => ({ id, title: `Answer ${id}`, why: "it follows", body: "b" });
const edit = (path: string, content: string) => ({ edit: { path, content } });
const writer = (spec: string | undefined, answers: unknown[] | undefined) => ({
  roles: {
    "spec-writer": {
      replies: [
        [
          ...(spec === undefined ? [] : [edit("spec.md", spec)]),
          ...(answers === undefined ? [] : [edit("answers.json", JSON.stringify(answers))]),
          { event: result },
        ],
      ],
    },
  },
});

function project() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-")));
  dirs.push(dir);
  cpSync(base, dir, { recursive: true });
  const home = mkdtempSync(join(tmpdir(), "werk-heldout-home-"));
  dirs.push(home);
  let script = "";
  let n = 0;
  const run = (argv: string[]) => {
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined && !k.startsWith("WERK_AGENT") && !k.startsWith("CLAUDE") && !k.startsWith("ANTHROPIC_")) env[k] = v;
    }
    env.HOME = home;
    env.PATH = [fakeDir, ...(env.PATH ?? "").split(delimiter).filter((d) => d !== fakeDir)].join(delimiter);
    env.WERK_AGENT_SCRIPT = script;
    const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd: dir, env });
    return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
  };
  const ok = (...argv: string[]) => {
    const r = run(argv);
    if (r.code !== 0) throw new Error(`werk ${argv.join(" ")} failed: ${r.out}${r.err}`);
    return r.out;
  };
  const add = (id: string, parent: string, decided: boolean) => {
    ok("add", id, "--title", `Card ${id}`, "--why", "w", "--parent", parent, "--who", "me");
    ok("accept", id, "--actor", "you");
    if (decided) {
      ok("kill", id, "--form", "revisit");
      ok("status", id, "decided");
    }
  };
  const play = (s: object) => {
    script = join(home, `script-${n++}.json`);
    writeFileSync(script, JSON.stringify(s));
  };
  const launches = () =>
    existsSync(`${script}.launches.jsonl`)
      ? readFileSync(`${script}.launches.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
      : [];
  const mapDir = join(dir, ".werk");
  const nodes = () => readFileSync(join(mapDir, "log.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const boardWrite = async (events: object[]) => {
    const { openBoard } = await import(resolve(root, "server/board/store"));
    (await openBoard(mapDir)).write(events);
  };
  return { dir, run, ok, add, play, launches, mapDir, nodes, boardWrite };
}

function checkout() {
  const p = project();
  p.add("checkout", "what", true);
  p.add("pay-card", "checkout", true);
  return p;
}

describe("plan spec stage", () => {
  test("10.1 an open first-tier card stops the plan", () => {
    const p = project();
    p.add("checkout", "what", true);
    p.add("pay-method", "checkout", false);
    p.add("pay-done", "checkout", true);
    p.play(writer(SPEC, []));
    const r = p.run(["plan", "checkout"]);
    expect(r.code).toBe(2);
    expect(r.err).toContain("pay-method");
    expect(p.launches()).toEqual([]);
  });

  test("10.2 a plan with an open second-tier card writes a spec and proposes ghosts", () => {
    const p = project();
    p.add("checkout", "what", true);
    p.add("pay-method", "checkout", true);
    p.add("payments", "what", true);
    p.add("pay-retry", "payments", false);
    p.ok("link", "pay-method", "payments", "--type", "depends_on", "--why", "needs payments");
    const before = readdirSync(p.dir).filter((f) => f !== ".werk").sort();
    p.play(writer(SPEC, [ANSWER("a1"), ANSWER("a2")]));
    const r = p.run(["plan", "checkout"]);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    const lines = r.out.split("\n").filter(Boolean);
    expect(lines.filter((l) => /scope/.test(l)).length).toBeGreaterThanOrEqual(1);
    expect(lines.filter((l) => /spec/.test(l)).length).toBeGreaterThanOrEqual(1);
    const msg = p.launches().find((l) => l.type === "message");
    expect(msg.text).toContain("pay-method");
    expect(msg.text).not.toContain("pay-retry");
    const map = p.run(["show", "a1"]);
    expect(map.out + map.err).toContain("a1");
    const log = p.nodes();
    for (const id of ["a1", "a2"]) {
      const added = log.find((e: any) => e.type === "added" && e.id === id);
      expect(added).toBeTruthy();
      expect(added.parent).toBe("checkout");
      expect(added.who).toBe("me");
    }
    expect(readFileSync(join(p.mapDir, "plans", "checkout", "spec.md"), "utf8")).toBe(SPEC);
    expect(readdirSync(p.dir).filter((f) => f !== ".werk").sort()).toEqual(before);
    const count = p.nodes().length;
    p.play(writer(SPEC, []));
    expect(p.run(["plan", "checkout"]).code).toBe(0);
    expect(p.nodes().length).toBe(count);
  });

  test("10.3 the cause of a spec stage stop is named", () => {
    const p = checkout();
    p.play(writer(SPEC, undefined));
    let r = p.run(["plan", "checkout"]);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/answer list.*missing/i);

    p.play(writer(SPEC, [ANSWER("a1"), ANSWER("pay-card")]));
    r = p.run(["plan", "checkout"]);
    expect(r.code).toBe(2);
    expect(r.err).toContain("pay-card");

    p.play(writer("## User stories\n\nnone\n", []));
    r = p.run(["plan", "checkout"]);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/no (numbered )?user story/i);

    p.play({ roles: { "spec-writer": { replies: [[{ event: { type: "assistant" } }]], hang: true } } });
    r = p.run(["plan", "checkout", "--silence", "2"]);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/spec writer/i);
    expect(r.err).toMatch(/silence/i);
  });

  async function shop() {
    const p = project();
    p.add("shop", "what", true);
    p.add("checkout", "shop", true);
    p.add("catalog", "shop", true);
    p.add("pay-card", "checkout", true);
    return p;
  }
  const start = (run: string, subtree: string) => ({ type: "run_started", run, subtree, pid: process.pid, stamp: { commit: "abc" } });

  test("10.4 a run on an ancestor refuses the plan", async () => {
    const p = await shop();
    await p.boardWrite([start("r-shop", "shop")]);
    p.play(writer(SPEC, []));
    const r = p.run(["plan", "checkout"]);
    expect(r.code).toBe(2);
    expect(r.err).toContain("r-shop");
    expect(r.err).toContain("shop");
    expect(p.launches()).toEqual([]);
  });

  test("10.5 a run on a sibling does not stop the plan", async () => {
    const p = await shop();
    await p.boardWrite([start("r-shop", "shop")]);
    await p.boardWrite([{ type: "run_ended", run: "r-shop", how: "finished", reason: "done" }]);
    await p.boardWrite([start("r-cat", "catalog")]);
    p.play(writer(SPEC, []));
    const r = p.run(["plan", "checkout"]);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(p.launches().some((l) => l.role === "spec-writer")).toBe(true);
  });

  test("10.6 a wrong plan command shows a clear message and help lists the verb", () => {
    const p = project();
    p.add("checkout", "what", true);
    p.play(writer(SPEC, []));
    let r = p.run(["plan", "no-such-card"]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("no-such-card");
    expect(r.err).toMatch(/not found|no card/i);
    expect(p.launches()).toEqual([]);
    r = p.run(["plan"]);
    expect(r.code).not.toBe(0);
    expect(r.err).toMatch(/subtree/i);
    const help = p.run(["help"]);
    const out = help.out + help.err;
    expect(out).toMatch(/plan/);
    expect(out).toContain("--timeout");
    expect(out).toContain("--silence");
  });
});
