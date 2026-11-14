import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { freshProject, makeProject } from "../../test/project";
import { openBoard } from "../board/store";
import { loadEventTypes } from "../map/load-events";
import { scanLog } from "./card-version";
import { marksFor, runTicketWatch } from "./watch";

const project = freshProject();
const run = (...argv: string[]) => project.run(argv);
const mapDir = () => join(project.dir, ".werk");
const boardLines = () =>
  readFileSync(join(mapDir(), "board.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));

const TICKET = `title: A
cites: sub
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

function planned(p = project) {
  const run = (...argv: string[]) => p.run(argv);
  run("add", "sub", "--title", "Sub", "--why", "w", "--parent", "what", "--who", "me");
  run("accept", "sub", "--actor", "you");
  run("kill", "sub", "--form", "revisit");
  run("status", "sub", "decided");
  const plan = join(p.dir, ".werk", "plans", "sub");
  const folder = join(plan, "tickets");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(plan, "spec.md"), "# Spec\n\n## User stories\n\n5. As an agent\n");
  writeFileSync(join(folder, "01-a.md"), TICKET);
  run("ticket", "place", "sub");
}
const retitle = () => {
  run("reopen", "sub");
  run("retitle", "sub", "Other words");
};
const marks = () => boardLines().filter((e) => e.type === "ticket_marked");

describe("ticket watch", () => {
  test("a retitle while no server runs blocks the ticket at the next start, once", async () => {
    planned();
    retitle();
    await runTicketWatch(mapDir());
    expect(marks()).toHaveLength(1);
    const [mark] = marks();
    expect(mark.reason).toContain("#sub retitled");
    expect(mark.reason).toContain("Other words");
    expect(mark.seen.log).toBe(join(mapDir(), "log.jsonl"));
    expect(mark.seen.events).toBeGreaterThan(3);
    expect(mark.seen.cards).toBeGreaterThanOrEqual(2);
    expect(run("ticket", "list").out).toContain("sub/1  blocked");
    await runTicketWatch(mapDir());
    expect(marks()).toHaveLength(1);
  });

  test("a note on a cited card moves nothing", async () => {
    planned();
    run("say", "sub", "hello");
    await runTicketWatch(mapDir());
    expect(marks()).toHaveLength(0);
  });

  test("an agent move of the marked ticket back to ready is refused", async () => {
    planned();
    retitle();
    await runTicketWatch(mapDir());
    const r = run("ticket", "move", "sub/1", "ready", "--reason", "fine");
    expect(r.code).not.toBe(0);
    expect(run("ticket", "list").out).toContain("sub/1  blocked");
  });

  const startRun = async (subtree: string) => {
    await loadEventTypes();
    const store = await openBoard(mapDir());
    store.write([
      { type: "run_started", run: "r1", subtree, pid: process.pid, stamp: { commit: "abc" } },
    ]);
    return store;
  };

  test("a retitle during a run in progress moves no ticket, and the first growth after the run blocks it", async () => {
    planned();
    const store = await startRun("sub");
    retitle();
    await runTicketWatch(mapDir());
    expect(marks()).toHaveLength(0);
    store.write([{ type: "run_ended", run: "r1", how: "finished", reason: "done" }]);
    await runTicketWatch(mapDir());
    expect(marks()).toHaveLength(1);
    expect(marks()[0].reason).toContain("#sub retitled");
  });

  test("a ticket of another subtree with no run in progress is blocked at once", async () => {
    planned();
    await startRun("other");
    retitle();
    await runTicketWatch(mapDir());
    expect(marks()).toHaveLength(1);
  });

  test("a run whose process is gone does not hold its tickets", async () => {
    planned();
    await startRun("sub");
    retitle();
    const board = (await openBoard(mapDir())).read().board;
    const scan = scanLog(readFileSync(join(mapDir(), "log.jsonl"), "utf8"));
    expect(marksFor(board, scan, () => false)).toHaveLength(1);
    expect(marksFor(board, scan, () => true)).toHaveLength(0);
  });

  test("a decision log outside a map folder is ignored", async () => {
    planned();
    retitle();
    const scratch = join(project.dir, "scratch");
    mkdirSync(scratch);
    writeFileSync(join(scratch, "log.jsonl"), readFileSync(join(mapDir(), "log.jsonl")));
    writeFileSync(join(scratch, "board.jsonl"), readFileSync(join(mapDir(), "board.jsonl")));
    await runTicketWatch(scratch);
    expect(readFileSync(join(scratch, "board.jsonl"), "utf8")).not.toContain("ticket_marked");
  });

  test("a scratch log that inherited the real project's settings still marks nothing", async () => {
    planned();
    retitle();
    const scratch = join(project.dir, "scratch");
    mkdirSync(scratch);
    writeFileSync(join(scratch, "log.jsonl"), readFileSync(join(mapDir(), "log.jsonl")));
    const saved = { log: process.env.WERK_LOG, board: process.env.WERK_BOARD };
    process.env.WERK_LOG = join(mapDir(), "log.jsonl");
    process.env.WERK_BOARD = join(mapDir(), "board.jsonl");
    try {
      await runTicketWatch(scratch);
    } finally {
      for (const [key, value] of [
        ["WERK_LOG", saved.log],
        ["WERK_BOARD", saved.board],
      ] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
    expect(marks()).toHaveLength(0);
  });

  test("a change in one project's map marks no ticket of another project", async () => {
    planned();
    const other = await makeProject();
    try {
      planned(other);
      const otherMap = join(other.dir, ".werk");
      const before = readFileSync(join(otherMap, "board.jsonl"), "utf8");
      retitle();
      await runTicketWatch(otherMap);
      expect(readFileSync(join(otherMap, "board.jsonl"), "utf8")).toBe(before);
      expect(marks()).toHaveLength(0);
      await runTicketWatch(mapDir());
      expect(marks()).toHaveLength(1);
    } finally {
      rmSync(other.dir, { recursive: true, force: true });
    }
  });

  test("a failed run writes an error, marks nothing and does not throw", async () => {
    planned();
    retitle();
    const broken = join(project.dir, "broken", ".werk");
    mkdirSync(join(broken, "board.jsonl"), { recursive: true });
    writeFileSync(join(broken, "log.jsonl"), readFileSync(join(mapDir(), "log.jsonl")));
    const errors: string[] = [];
    await runTicketWatch(broken, (m) => errors.push(m));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("ticket watch failed");
    expect(marks()).toHaveLength(0);
  });
});
