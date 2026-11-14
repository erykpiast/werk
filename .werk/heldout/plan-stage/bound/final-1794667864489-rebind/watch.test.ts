// Held-out tests of plan-stage/14: the cited-card watch is scoped to its own project and records what it read.
import { afterAll, describe, expect, test } from "bun:test";
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const main = join(root, "server", "cli", "main.ts");
const base = process.env.WERK_BASE as string;
const first = Number(process.env.WERK_PORT_FIRST);
const last = Number(process.env.WERK_PORT_LAST);

const dirs: string[] = [];
const servers: { stop: () => void }[] = [];
afterAll(() => {
  for (const s of servers) s.stop();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const TICKET = (card: string) => `title: A
cites: ${card}
blocked_by:
stories: 5
touches: map view

## What to build

Text.

## Acceptance criteria

- [ ] One.

## Checks

- \`make test\`
`;

type Proj = ReturnType<typeof project>;

function project(opts: { subtree: string; card: string; fromBase?: boolean; open?: boolean }) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-")));
  dirs.push(dir);
  if (opts.fromBase === false) {
    // A small map built from nothing: the two root cards only.
    Bun.spawnSync(["git", "init", "--quiet"], { cwd: dir });
    Bun.spawnSync([process.execPath, join(root, ".werk-heldout", "mkmap.ts")], { cwd: dir });
    writeFileSync(join(dir, "spec.md"), "# Spec\n\n## User stories\n\n5. As an agent\n");
  } else {
    cpSync(base, dir, { recursive: true });
  }
  const run = (argv: string[], env: Record<string, string> = {}) => {
    const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd: dir, env: { ...process.env, ...env } });
    return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
  };
  const ok = (...argv: string[]) => {
    const r = run(argv);
    if (r.code !== 0) throw new Error(`werk ${argv.join(" ")} failed: ${r.out}${r.err}`);
    return r.out;
  };
  const decided = (id: string, parent: string) => {
    ok("add", id, "--title", `Card ${id}`, "--why", "w", "--parent", parent, "--who", "me");
    ok("accept", id, "--actor", "you");
    ok("kill", id, "--form", "revisit");
    ok("status", id, "decided");
  };
  if (!readFileSync(join(dir, ".werk", "log.jsonl"), "utf8").includes(`"id":"${opts.subtree}"`)) {
    decided(opts.subtree, "what");
  }
  if (opts.open) {
    // An open card: its words change with one event.
    ok("add", opts.card, "--title", `Card ${opts.card}`, "--why", "w", "--parent", opts.subtree, "--who", "me");
    ok("accept", opts.card, "--actor", "you");
  } else {
    decided(opts.card, opts.subtree);
  }
  const folder = join(dir, "tickets");
  Bun.spawnSync(["mkdir", folder]);
  writeFileSync(join(folder, "01-a.md"), TICKET(opts.card));
  ok("ticket", "place", folder, "--spec", join(dir, "spec.md"), "--subtree", opts.subtree, "--cards", opts.card);
  const boardPath = join(dir, ".werk", "board.jsonl");
  const logPath = join(dir, ".werk", "log.jsonl");
  const board = () =>
    (existsSync(boardPath) ? readFileSync(boardPath, "utf8") : "")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  const marks = () => board().filter((e) => e.type === "ticket_marked");
  const list = () => ok("ticket", "list");
  return { dir, run, ok, decided, board, marks, list, boardPath, logPath };
}

/** Starts this checkout's `werk serve` on a port of the given range and waits until it listens. */
async function serve(p: { dir: string }, env: Record<string, string> = {}) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const port = first + Math.floor(Math.random() * (last - first + 1));
    const proc = Bun.spawn([process.execPath, main, "serve", "--port", String(port)], {
      cwd: p.dir,
      env: { ...process.env, ...env },
      stdout: "pipe",
      stderr: "pipe",
    });
    const stop = () => proc.kill("SIGTERM");
    const text: string[] = [];
    const reader = proc.stdout.getReader();
    const deadline = Date.now() + 15000;
    let up = false;
    let pending = reader.read();
    while (Date.now() < deadline) {
      const next = await Promise.race([pending, Bun.sleep(500).then(() => "tick" as const)]);
      if (next === "tick") continue;
      if (next.done) break;
      text.push(new TextDecoder().decode(next.value));
      if (text.join("").includes("serving on")) {
        up = true;
        break;
      }
      pending = reader.read();
    }
    if (up) {
      const s = { stop };
      servers.push(s);
      return s;
    }
    stop();
  }
  throw new Error("server did not start");
}

async function until(check: () => boolean, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return true;
    await Bun.sleep(100);
  }
  return check();
}

/** Time for the server to react to a write whose effect must not happen. */
const settle = () => Bun.sleep(2500);

const change = (p: Proj, card: string, body = "new text") => {
  p.ok("reopen", card);
  p.ok("edit", card, "--body", body);
};

describe("ticket watch scope", () => {
  test("14.1 a scratch decision log marks no ticket", async () => {
    const p = project({ subtree: "plan", card: "plan-a" });
    const ticketLines = p.board().length;
    const scratch = project({ subtree: "scr", card: "scr-x" });
    const settings = { WERK_LOG: p.logPath, WERK_BOARD: p.boardPath, WERK_PIPELINE: join(p.dir, ".werk", "pipeline.jsonl") };
    await serve(scratch, settings);
    // The scratch map grows while the server runs.
    scratch.decided("scr-y", "scr");
    scratch.ok("say", "scr-y", "hello");
    await settle();
    expect(p.marks()).toHaveLength(0);
    expect(p.list()).toMatch(/plan\/1 +ready/);
    expect(p.board()).toHaveLength(ticketLines);
    expect(p.board().filter((e) => e.type === "ticket_planned")).toHaveLength(1);
    expect(scratch.marks()).toHaveLength(0);
  }, 60000);

  test("14.2 a blocking event names the log it read", async () => {
    const p = project({ subtree: "plan", card: "plan-a", fromBase: false, open: true });
    // Make the log hold 12 events that build 5 cards: add notes or another card as needed.
    const count = () => readFileSync(p.logPath, "utf8").split("\n").filter(Boolean).length;
    expect(count()).toBe(8); // two roots, plan and plan-a
    p.ok("add", "extra", "--title", "Card extra", "--why", "w", "--parent", "plan", "--who", "me");
    p.ok("accept", "extra", "--actor", "you");
    p.ok("say", "extra", "first note");
    p.ok("say", "extra", "second note");
    expect(count()).toBe(12);
    await serve(p);
    await Bun.sleep(1000);
    expect(p.marks()).toHaveLength(0);
    p.ok("retitle", "plan-a", "New words of the card");
    expect(count()).toBe(13);
    await until(() => p.marks().length > 0);
    const [mark] = p.marks();
    expect(mark).toBeDefined();
    expect(p.list()).toMatch(/plan\/1 +blocked/);
    expect(mark.seen.log).toBe(p.logPath);
    expect(mark.seen.events).toBe(13);
    expect(mark.seen.cards).toBe(5);
  }, 60000);

  test("14.3 a running run holds back the mark until the run ends", async () => {
    const p = project({ subtree: "build", card: "build-a" });
    appendFileSync(
      p.boardPath,
      `${JSON.stringify({ type: "run_started", run: "r1", subtree: "build", pid: process.pid, stamp: { commit: "abc" } })}\n`,
    );
    await serve(p);
    change(p, "build-a", "text during the run");
    await settle();
    expect(p.list()).toMatch(/build\/1 +ready/);
    expect(p.marks()).toHaveLength(0);
    appendFileSync(p.boardPath, `${JSON.stringify({ type: "run_ended", run: "r1", how: "finished", reason: "done" })}\n`);
    await Bun.sleep(500);
    p.ok("say", "build-a", "next change");
    p.ok("edit", "build-a", "--why", "a changed reason");
    expect(await until(() => p.marks().length > 0)).toBe(true);
    expect(p.list()).toMatch(/build\/1 +blocked/);
    expect(p.marks()[0].seen.log).toBe(p.logPath);
  }, 60000);

  test("14.4 a change in one project does not mark tickets of another project", async () => {
    const alpha = project({ subtree: "shared", card: "shared-name" });
    const beta = project({ subtree: "shared", card: "shared-name" });
    await serve(alpha);
    await serve(beta);
    change(alpha, "shared-name");
    expect(await until(() => alpha.marks().length > 0)).toBe(true);
    expect(alpha.list()).toMatch(/shared\/1 +blocked/);
    await settle();
    expect(beta.list()).toMatch(/shared\/1 +ready/);
    expect(beta.marks()).toHaveLength(0);
  }, 60000);
});
