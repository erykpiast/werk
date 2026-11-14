import { afterEach, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { freshProject } from "../../test/project";
import type { StepDetail } from "../board/step-detail";
import { BOARD_FILE, openBoard } from "../board/store";
import type { TicketDetail } from "../board/ticket-detail";
import { openStore } from "../map/store";
import { makeHandler } from "../serve/handler";
import { startLive } from "../serve/live";
import { TOKEN_HEADER } from "../serve/trust";
import { routes } from "./router";

const project = freshProject();
const open: (() => void)[] = [];
afterEach(() => {
  for (const close of open.splice(0)) close();
});

const TICKET = `title: One
cites: a
blocked_by:
stories: 1
touches: board

## What to build

Do the thing.

## Acceptance criteria

- [ ] It is done.

## Checks

- \`make test\`
`;

async function start() {
  const store = await openStore(`${project.dir}/.werk`);
  const live = startLive(store.dir);
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: makeHandler({ project: "p", pid: 1, live, read: store.read, store }, routes),
  });
  open.push(() => {
    live.close();
    void server.stop(true);
  });
  const base = `http://127.0.0.1:${server.port}`;
  const board = (...events: object[]) =>
    appendFileSync(
      `${project.dir}/.werk/${BOARD_FILE}`,
      `${events.map((e) => JSON.stringify(e)).join("\n")}\n`,
    );
  return { base, board, token: live.token };
}

test("the ticket read shows the brief from the plan folder, and a missing ticket is not found", async () => {
  const { base, board } = await start();
  mkdirSync(`${project.dir}/.werk/plans/t/tickets`, { recursive: true });
  writeFileSync(`${project.dir}/.werk/plans/t/tickets/01-one.md`, TICKET);
  board({ type: "ticket_planned", id: "t/1", title: "One" });
  const res = await fetch(`${base}/api/ticket/${encodeURIComponent("t/1")}`);
  expect(res.status).toBe(200);
  const detail = (await res.json()) as TicketDetail;
  expect(detail.brief?.what).toBe("Do the thing.");
  expect(detail.checks).toEqual(["make test"]);
  expect(detail.log).toBeUndefined();
  expect((await fetch(`${base}/api/ticket/${encodeURIComponent("t/9")}`)).status).toBe(404);
});

test("a building ticket's read carries the last summarised lines of its session log", async () => {
  const { base, board } = await start();
  mkdirSync(`${project.dir}/.werk/sessions`, { recursive: true });
  const stored = (text: string, at: string) =>
    JSON.stringify({
      at,
      line: JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text }] } }),
    });
  writeFileSync(
    `${project.dir}/.werk/sessions/s1.jsonl`,
    `${stored("first", "2026-11-09T10:00:00.000Z")}\n${stored("second", "2026-11-09T10:00:01.000Z")}\n`,
  );
  board(
    { type: "ticket_planned", id: "t/2", title: "Two" },
    { type: "ticket_moved", id: "t/2", to: "building" },
    {
      type: "session_started",
      session: "s1",
      pid: process.pid,
      log: "sessions/s1.jsonl",
      ticket: "t/2",
    },
  );
  const read = async () =>
    (await (await fetch(`${base}/api/ticket/${encodeURIComponent("t/2")}`)).json()) as TicketDetail;
  const detail = await read();
  expect(detail.running).toBe(true);
  expect(detail.log?.map((l) => l.text)).toEqual(["first", "second"]);
  appendFileSync(
    `${project.dir}/.werk/sessions/s1.jsonl`,
    `${stored("third", "2026-11-09T10:00:02.000Z")}\n`,
  );
  expect((await read()).log?.map((l) => l.text)).toEqual(["first", "second", "third"]);
});

test("the archive without the token is refused and writes nothing; with it, the ticket is archived", async () => {
  const { base, board, token } = await start();
  board({ type: "ticket_planned", id: "t/3", title: "Three" });
  const path = `${base}/api/ticket-archive/${encodeURIComponent("t/3")}`;
  expect((await fetch(path, { method: "POST" })).status).toBe(403);
  const store = await openBoard(`${project.dir}/.werk`);
  expect(store.read().board.tickets.get("t/3")?.archived).toBe(false);
  const ok = await fetch(path, { method: "POST", headers: { [TOKEN_HEADER]: token } });
  expect(ok.status).toBe(200);
  expect(store.read().board.tickets.get("t/3")?.archived).toBe(true);
  // A second archive is refused by the move rules, and an unknown ticket is not found.
  const again = await fetch(path, { method: "POST", headers: { [TOKEN_HEADER]: token } });
  expect(again.status).toBe(409);
  const unknown = await fetch(`${base}/api/ticket-archive/${encodeURIComponent("t/99")}`, {
    method: "POST",
    headers: { [TOKEN_HEADER]: token },
  });
  expect(unknown.status).toBe(404);
});

test("the trigger needs the token and a run in progress, then moves a ready ticket into building", async () => {
  const { base, board, token } = await start();
  board({ type: "ticket_planned", id: "tr/1", title: "Trigger me" });
  const path = `${base}/api/ticket-trigger/${encodeURIComponent("tr/1")}`;
  const post = () => fetch(path, { method: "POST", headers: { [TOKEN_HEADER]: token } });
  expect((await fetch(path, { method: "POST" })).status).toBe(403);
  expect((await post()).status).toBe(409);
  board({
    type: "run_started",
    run: "r1",
    subtree: "tr",
    pid: process.pid,
    stamp: { commit: "abc" },
  });
  const store = await openBoard(`${project.dir}/.werk`);
  expect((await post()).status).toBe(200);
  expect(store.read().board.tickets.get("tr/1")?.column).toBe("building");
  expect((await post()).status).toBe(409);
  const unknown = await fetch(`${base}/api/ticket-trigger/${encodeURIComponent("tr/99")}`, {
    method: "POST",
    headers: { [TOKEN_HEADER]: token },
  });
  expect(unknown.status).toBe(404);
});

test("a step read returns a check's failed tests and cause, the grade and the findings of a pass, and refuses a stranger", async () => {
  const { base, board } = await start();
  const dir = `${project.dir}/.werk`;
  mkdirSync(`${dir}/checks`, { recursive: true });
  writeFileSync(`${dir}/checks/b-test.log`, "(fail) a broken test [2ms]\n1 fail\n");
  const pipeline = (...events: object[]) =>
    appendFileSync(`${dir}/pipeline.jsonl`, `${events.map((e) => JSON.stringify(e)).join("\n")}\n`);
  const cost = { usd: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  const ended = (stepId: string, more: object) => ({
    type: "step_ended",
    run: "sb1",
    stepId,
    at: "2026-11-09T10:00:09.000Z",
    wallMs: 1000,
    cost,
    ...more,
  });
  const started = (stepId: string, step: string) => ({
    type: "step_started",
    run: "sb1",
    stepId,
    step,
    pass: 1,
    at: "2026-11-09T10:00:00.000Z",
  });
  pipeline(
    started("sb1-p1-test", "check test"),
    ended("sb1-p1-test", {
      result: "red",
      gate: "test",
      cause: "code",
      detail: "checks/b-test.log",
    }),
    started("g1", "grader"),
    ended("g1", { result: "ok" }),
    started("r1", "reviewer"),
    ended("r1", { result: "ok" }),
    started("esc", "check escape"),
    ended("esc", { result: "green", detail: "../../outside" }),
  );
  board(
    { type: "ticket_planned", id: "st/1", title: "One" },
    { type: "ticket_planned", id: "st/2", title: "Two" },
    { type: "ticket_moved", id: "st/1", to: "building" },
    {
      type: "build_started",
      build: "sb1",
      id: "st/1",
      pid: process.pid,
      cap: 5,
      stamp: { commit: "x" },
    },
    {
      type: "pass_recorded",
      build: "sb1",
      pass: 1,
      result: "red",
      gate: { kind: "grader", card: "c" },
      class: "judge",
      grade: {
        lines: [{ id: "c", label: "card c", score: 2, gap: "wrong", pass: false }],
        missing: [],
        advice: [],
      },
      review: {
        findings: [{ area: "tests", severity: "HIGH", file: "a.ts", impact: "i", fix: "f" }],
      },
    },
  );
  const read = (id: string, run: string, step: string) =>
    fetch(
      `${base}/api/ticket-step/${encodeURIComponent(id)}?run=${run}&step=${encodeURIComponent(step)}`,
    );
  const check = (await (await read("st/1", "sb1", "sb1-p1-test")).json()) as StepDetail;
  expect(check).toMatchObject({
    state: "failed",
    gate: "test",
    cause: "code",
    failedTests: ["a broken test"],
  });
  const grader = (await (await read("st/1", "sb1", "g1")).json()) as StepDetail;
  expect(grader.grade?.lines[0]).toMatchObject({ score: 2, gap: "wrong" });
  expect(grader.gate).toBe("grader on c");
  const reviewer = (await (await read("st/1", "sb1", "r1")).json()) as StepDetail;
  expect(reviewer.review?.findings[0]?.severity).toBe("HIGH");
  // A detail name that leaves the folder is not read.
  expect(((await (await read("st/1", "sb1", "esc")).json()) as StepDetail).output).toBeUndefined();
  expect((await read("st/2", "sb1", "g1")).status).toBe(404);
  expect((await read("st/1", "sb1", "nope")).status).toBe(404);
});
