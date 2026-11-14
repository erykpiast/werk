// The named behaviours of the Stop route. See #ui-board-plan and #proj-serve-trust.
// A stand-in sends the signal, so no real process is ended.
import { afterEach, expect, test } from "bun:test";
import { appendFileSync } from "node:fs";
import { freshProject } from "../../test/project";
import { BOARD_FILE } from "../board/store";
import { openStore } from "../map/store";
import { type GroupSignal, setGroupSignal } from "../pipeline/run-stop";
import { makeHandler } from "../serve/handler";
import { startLive } from "../serve/live";
import { TOKEN_HEADER } from "../serve/trust";
import { routes } from "./router";

const project = freshProject();
const open: (() => void)[] = [];
afterEach(() => {
  setGroupSignal();
  for (const close of open.splice(0)) close();
});

const stamp = { commit: "c" };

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
  const board = (...events: object[]) =>
    appendFileSync(
      `${project.dir}/.werk/${BOARD_FILE}`,
      `${events.map((e) => JSON.stringify(e)).join("\n")}\n`,
    );
  const sent: [number, string][] = [];
  const signal: GroupSignal = (pid, name) => {
    sent.push([pid, name]);
  };
  setGroupSignal(signal);
  const post = (path: string, token = true) =>
    fetch(`http://127.0.0.1:${server.port}${path}`, {
      method: "POST",
      headers: token ? { [TOKEN_HEADER]: live.token } : {},
    });
  return { board, post, sent };
}

test("a Stop request without the token is refused and signals nothing", async () => {
  const { board, post, sent } = await start();
  board({ type: "plan_started", plan: "p1", subtree: "sub", pid: process.pid, stamp });
  expect((await post("/api/subtree-stop/sub", false)).status).toBe(403);
  expect(sent).toEqual([]);
});

test("a Stop request for a subtree with no live process is refused with a plain message", async () => {
  const { board, post, sent } = await start();
  const none = await post("/api/subtree-stop/sub");
  expect(none.status).toBe(409);
  expect(((await none.json()) as { error: string }).error).toContain("no plan or run process");
  board(
    { type: "plan_started", plan: "p1", subtree: "sub", pid: process.pid, stamp },
    { type: "plan_ended", plan: "p1", how: "ok", reason: "done" },
  );
  expect((await post("/api/subtree-stop/sub")).status).toBe(409);
  expect(sent).toEqual([]);
});

test("a Stop request signals the process group of a running plan", async () => {
  const { board, post, sent } = await start();
  board({ type: "plan_started", plan: "p1", subtree: "sub", pid: process.pid, stamp });
  expect((await post("/api/subtree-stop/sub")).status).toBe(200);
  expect(sent).toEqual([[process.pid, "SIGTERM"]]);
});

test("a Stop request signals the process of a live run once the plan has ended", async () => {
  const { board, post, sent } = await start();
  board(
    { type: "plan_started", plan: "p1", subtree: "sub", pid: process.pid, stamp },
    { type: "plan_ended", plan: "p1", how: "ok", reason: "done" },
    { type: "run_started", run: "r1", subtree: "sub", pid: process.pid, stamp },
  );
  expect((await post("/api/subtree-stop/sub")).status).toBe(200);
  expect(sent).toEqual([[process.pid, "SIGTERM"]]);
});
