import { afterEach, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { freshProject } from "../../test/project";
import type { PlanDetail } from "../board/plan-detail";
import { BOARD_FILE } from "../board/store";
import { openStore } from "../map/store";
import { makeHandler } from "../serve/handler";
import { startLive } from "../serve/live";
import { routes } from "./router";

const project = freshProject();
const open: (() => void)[] = [];
afterEach(() => {
  for (const close of open.splice(0)) close();
});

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
  return `http://127.0.0.1:${server.port}`;
}

const stored = (text: string) =>
  `${JSON.stringify({
    at: "2026-11-09T10:00:00.000Z",
    line: JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text }] } }),
  })}\n`;

test("the plan read answers with no token: writer logs, spec, tickets and the end; an unknown subtree is 404", async () => {
  const base = await start();
  const dir = `${project.dir}/.werk`;
  mkdirSync(`${dir}/plans/pl/tickets`, { recursive: true });
  mkdirSync(`${dir}/sessions`, { recursive: true });
  writeFileSync(`${dir}/plans/pl/spec.md`, "The spec of pl.");
  writeFileSync(`${dir}/plans/pl/tickets/01-one.md`, "title: One\ncites:\n");
  writeFileSync(`${dir}/sessions/spec-1.jsonl`, stored("spec line"));
  const step = (stepId: string, name: string) => ({
    type: "step_started",
    run: "plan-pl",
    stepId,
    step: name,
    at: "2026-11-09T10:00:00.000Z",
  });
  appendFileSync(`${dir}/pipeline.jsonl`, `${JSON.stringify(step("spec-1", "spec-writer"))}\n`);
  appendFileSync(
    `${dir}/${BOARD_FILE}`,
    `${[
      {
        type: "plan_started",
        plan: "plan-pl",
        subtree: "pl",
        pid: process.pid,
        stamp: { commit: "c" },
      },
      { type: "ticket_planned", id: "pl/1", title: "One", plan: "plan-pl" },
    ]
      .map((e) => JSON.stringify(e))
      .join("\n")}\n`,
  );
  const res = await fetch(`${base}/api/plan/pl`);
  expect(res.status).toBe(200);
  const detail = (await res.json()) as PlanDetail;
  expect(detail.state).toBe("creating");
  expect(detail.spec).toBe("The spec of pl.");
  expect(detail.specWriter).toMatchObject({ state: "running" });
  expect(detail.specWriter.state === "running" && detail.specWriter.lines[0]?.text).toBe(
    "spec line",
  );
  expect(detail.ticketWriter).toEqual({ state: "not-started" });
  expect(detail.tickets).toEqual([
    { id: "pl/1", number: 1, title: "One", column: "ready", archived: false },
  ]);
  expect((await fetch(`${base}/api/plan/none`)).status).toBe(404);
});
