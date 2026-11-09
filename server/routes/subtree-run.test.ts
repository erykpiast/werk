// The named behaviours of the Resume and Restart routes. See #ui-build-resume and #build-run-guard.
import { afterEach, expect, test } from "bun:test";
import { appendFileSync } from "node:fs";
import { freshProject } from "../../test/project";
import { BOARD_FILE } from "../board/store";
import { openStore } from "../map/store";
import { type RunStart, setRunSpawner } from "../pipeline/run-spawn";
import { makeHandler } from "../serve/handler";
import { startLive } from "../serve/live";
import { TOKEN_HEADER } from "../serve/trust";
import { routes } from "./router";

const project = freshProject();
const open: (() => void)[] = [];
afterEach(() => {
  setRunSpawner();
  for (const close of open.splice(0)) close();
});

const stamp = { commit: "c" };

async function start() {
  project.run(["add", "sub", "--title", "Sub", "--why", "w", "--parent", "what", "--who", "me"]);
  project.run(["accept", "sub", "--actor", "you"]);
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
  const spawned: RunStart[] = [];
  let refusal: string | undefined;
  setRunSpawner((s) => {
    spawned.push(s);
    return Promise.resolve(refusal);
  });
  const refuseWith = (text: string) => {
    refusal = text;
  };
  const post = (path: string, token = true) =>
    fetch(`http://127.0.0.1:${server.port}${path}`, {
      method: "POST",
      headers: token ? { [TOKEN_HEADER]: live.token } : {},
    });
  const read = (path: string) => fetch(`http://127.0.0.1:${server.port}${path}`);
  board(
    { type: "target_set", path: project.dir },
    { type: "ticket_planned", id: "sub/1", title: "One" },
  );
  return { board, post, read, spawned, refuseWith };
}

test("a Resume request without the token is refused and starts nothing", async () => {
  const { post, spawned } = await start();
  const res = await post("/api/subtree-resume/sub", false);
  expect(res.status).toBe(403);
  expect(spawned).toEqual([]);
});

test("a Resume with the token starts the run of the subtree as a process", async () => {
  const { post, spawned } = await start();
  const res = await post("/api/subtree-resume/sub");
  expect(res.status).toBe(200);
  expect(spawned).toEqual([{ kind: "resume", subtree: "sub", projectDir: project.dir }]);
});

test("a start that the command line refuses at once answers its error", async () => {
  const { post, refuseWith } = await start();
  refuseWith("a run is in progress");
  const res = await post("/api/subtree-resume/sub");
  expect(res.status).toBe(409);
  expect(((await res.json()) as { error: string }).error).toBe("a run is in progress");
});

test("a Restart with the token starts the confirmed restart", async () => {
  const { post, spawned } = await start();
  expect((await post("/api/subtree-restart/sub")).status).toBe(200);
  expect(spawned[0]?.kind).toBe("restart");
});

test("a run in progress on the subtree or an ancestor refuses both and names the run", async () => {
  const { post, board, spawned } = await start();
  board({ type: "run_started", run: "r1", subtree: "what", pid: process.pid, stamp });
  for (const verb of ["resume", "restart"]) {
    const res = await post(`/api/subtree-${verb}/sub`);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toContain("run r1");
  }
  expect(spawned).toEqual([]);
});

test("a subtree with no unfinished ticket refuses", async () => {
  const { post, spawned } = await start();
  expect((await post("/api/subtree-resume/none")).status).toBe(409);
  expect(spawned).toEqual([]);
});

test("the subtree read gives the state that the card hero draws, and the board read carries it", async () => {
  const { read, board } = await start();
  board(
    { type: "run_started", run: "r1", subtree: "sub", pid: 2147483646, stamp },
    { type: "run_ended", run: "r1", how: "stopped", reason: "stopped by SIGINT" },
  );
  const state = (await (await read("/api/subtree/sub")).json()) as {
    unfinished: number;
    run: { state: string; reason?: string };
  };
  expect(state.unfinished).toBe(1);
  expect(state.run).toMatchObject({ state: "stopped", reason: "stopped by SIGINT" });
  const view = (await (await read("/api/board")).json()) as {
    subtrees: { subtree: string; run: { state: string } }[];
  };
  expect(view.subtrees).toMatchObject([{ subtree: "sub", run: { state: "stopped" } }]);
});
