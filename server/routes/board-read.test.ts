import { afterEach, expect, test } from "bun:test";
import { appendFileSync } from "node:fs";
import { freshProject } from "../../test/project";
import { BOARD_FILE } from "../board/store";
import type { BoardView } from "../board/view";
import { openStore } from "../map/store";
import { makeHandler } from "../serve/handler";
import { startLive } from "../serve/live";
import { routes } from "./router";

const project = freshProject();
const open: (() => void)[] = [];
afterEach(() => {
  for (const close of open.splice(0)) close();
});

async function start(): Promise<string> {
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

test("the board read needs no token, and an empty board has five columns and no tickets", async () => {
  const base = await start();
  const res = await fetch(`${base}/api/board`);
  expect(res.status).toBe(200);
  const view = (await res.json()) as BoardView;
  expect(view.columns).toEqual(["blocked", "ready", "building", "merging", "done"]);
  expect(view.tickets).toEqual([]);
});

test("the board read shows each ticket in its column, and a session of this process runs its ticket", async () => {
  const base = await start();
  const lines = [
    { type: "ticket_planned", id: "t/1", title: "One" },
    { type: "ticket_moved", id: "t/1", to: "building" },
    { type: "session_started", session: "s1", pid: process.pid, log: "s1.jsonl", ticket: "t/1" },
    { type: "ticket_planned", id: "t/2", title: "Two" },
  ];
  appendFileSync(
    `${project.dir}/.werk/${BOARD_FILE}`,
    `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`,
  );
  const view = (await (await fetch(`${base}/api/board`)).json()) as BoardView;
  expect(view.tickets.map((t) => [t.id, t.column, t.running])).toEqual([
    ["t/1", "building", true],
    ["t/2", "ready", false],
  ]);
});

test("the board address answers the app page", async () => {
  const base = await start();
  expect((await fetch(`${base}/board`)).status).toBe(503);
});
