import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { freshProject } from "../../test/project";
import { openStore } from "../map/store";
import { makeHandler } from "../serve/handler";
import { type Live, startLive } from "../serve/live";
import { TOKEN_HEADER } from "../serve/trust";
import { routes } from "./router";

const project = freshProject();
const open: (() => void)[] = [];
afterEach(() => {
  for (const close of open.splice(0)) close();
});

const real = (id: string, parent: string) => [
  { type: "added", id, kind: "card", title: `Card ${id}`, why: "because", parent },
  { type: "accepted", id },
];

async function start() {
  const store = await openStore(`${project.dir}/.werk`);
  store.write([
    ...real("a", "what"),
    ...real("b", "a"),
    ...real("c", "a"),
    { type: "added", id: "g", kind: "card", title: "Ghost", why: "w", parent: "a" },
    ...real("z", "what"),
    { type: "removal_proposed", id: "z" },
  ]);
  const live: Live = startLive(store.dir, {}, () => ({
    page: async () => "<html><head></head><body>app</body></html>",
    asset: async () => undefined,
    close() {},
  }));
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
  const html = await (await fetch(`${base}/v/map`)).text();
  const token = /name="werk-token" content="([^"]+)"/.exec(html)?.[1] as string;
  const post = (path: string, body?: unknown, withToken = true) =>
    fetch(`${base}${path}`, {
      method: "POST",
      headers: withToken ? { [TOKEN_HEADER]: token } : {},
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const log = () => readFileSync(`${project.dir}/.werk/log.jsonl`, "utf8");
  return { store, post, log };
}

test("a write without the token is refused and appends nothing", async () => {
  const { post, log } = await start();
  const before = log();
  expect((await post("/api/accept/g", undefined, false)).status).toBe(403);
  expect((await post("/api/remove/b", {}, false)).status).toBe(403);
  expect(log()).toBe(before);
});

test("the accept makes a ghost real", async () => {
  const { post, store } = await start();
  const res = await post("/api/accept/g");
  expect(res.status).toBe(200);
  expect(store.read().map.nodes.get("g")?.ghost).toBe(false);
});

test("the accept of a pending removal takes the card out of the map", async () => {
  const { post, store } = await start();
  expect((await post("/api/accept/z")).status).toBe(200);
  expect(store.read().map.nodes.has("z")).toBe(false);
});

test("the accept of a node with nothing pending is refused as already done", async () => {
  const { post, log } = await start();
  const before = log();
  expect((await post("/api/accept/b")).status).toBe(409);
  expect((await post("/api/accept/nope")).status).toBe(404);
  expect(log()).toBe(before);
});

test("a removal with the reparent choice moves the children to the parent", async () => {
  const { post, store } = await start();
  const res = await post("/api/remove/a", { reparent: true });
  expect(res.status).toBe(200);
  const map = store.read().map;
  expect(map.nodes.has("a")).toBe(false);
  expect(map.nodes.get("b")?.parent).toBe("what");
  expect(map.nodes.get("c")?.parent).toBe("what");
});

test("a removal without the reparent choice takes the whole subtree", async () => {
  const { post, store } = await start();
  expect(await (await post("/api/remove/a", {})).json()).toMatchObject({ ok: true });
  const map = store.read().map;
  expect(["a", "b", "c"].some((id) => map.nodes.has(id))).toBe(false);
});

test("a removal that a map rule refuses answers the rule and appends nothing", async () => {
  const { post, log } = await start();
  const before = log();
  const res = await post("/api/remove/what", {});
  expect(res.status).toBe(409);
  expect(((await res.json()) as { error: string }).error).toContain("top card");
  expect((await post("/api/remove/g", {})).status).toBe(409);
  expect(log()).toBe(before);
});
