import { afterEach, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { freshProject } from "../../test/project";
import { openStore } from "../map/store";
import { makeHandler } from "../serve/handler";
import { type Live, startLive } from "../serve/live";
import { routes } from "./router";

const project = freshProject();
const open: (() => void)[] = [];
afterEach(() => {
  for (const close of open.splice(0)) close();
});

async function start(): Promise<string> {
  const store = await openStore(`${project.dir}/.werk`);
  store.write([
    { type: "added", id: "a", kind: "card", title: "Alpha", why: "because", parent: "what" },
    { type: "accepted", id: "a" },
    { type: "added", id: "x:opt0", kind: "option", title: "Option <1>", why: "w", whyNot: "n" },
  ]);
  const live: Live = startLive(store.dir, {}, () => ({
    page: async () => "<html><head></head><body>app</body></html>",
    asset: async (req) =>
      new URL(req.url).pathname === "/main.js" ? new Response("js") : undefined,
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
  return `http://127.0.0.1:${server.port}`;
}

test("the card read answers one card's HTML with its parent link", async () => {
  const base = await start();
  const res = await fetch(`${base}/api/card/a`);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("text/html");
  const html = await res.text();
  expect(html).toContain(">Alpha</span></h1>");
  expect(html).toContain('<a href="/map/what">');
});

test("the card read takes an encoded option id, and an unknown id answers the not-found page", async () => {
  const base = await start();
  expect(await (await fetch(`${base}/api/card/x%3Aopt0`)).text()).toContain("Option &lt;1&gt;");
  const missing = await fetch(`${base}/api/card/nope`);
  expect(missing.status).toBe(404);
  expect(await missing.text()).toContain("Card not found");
  const bad = await fetch(`${base}/api/card/%E0%A4%A`);
  expect(bad.status).toBe(404);
});

test("the home read answers what and how side by side", async () => {
  const base = await start();
  const html = await (await fetch(`${base}/api/home`)).text();
  expect(html).toContain('data-root="what"');
  expect(html).toContain('data-root="how"');
  expect(html).toContain("Alpha");
});

test("the page answers the bare address and the map views with the token, and no other address", async () => {
  const base = await start();
  for (const path of ["/", "/map", "/map/a", "/map/zzz"]) {
    const res = await fetch(base + path);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('name="werk-token"');
    expect(html).toContain('name="werk-project" content="p"');
  }
  for (const path of ["/v/board", "/v/map", "/v/map/a", "/map/a/b", "/nope"]) {
    expect((await fetch(base + path)).status).toBe(404);
  }
});

test("a client file comes from the client, only for a GET", async () => {
  const base = await start();
  expect(await (await fetch(`${base}/main.js`)).text()).toBe("js");
  expect((await fetch(`${base}/main.js`, { method: "POST" })).status).toBe(404);
});

test("the index read answers JSON with no token, with the counts and without a ghost", async () => {
  const base = await start();
  const res = await fetch(`${base}/api/index`);
  expect(res.status).toBe(200);
  const index = (await res.json()) as { nodes: { id: string }[]; counts: Record<string, unknown> };
  expect(index.nodes.map((n) => n.id)).toContain("a");
  expect(index.nodes.map((n) => n.id)).not.toContain("x:opt0");
  expect(index.counts.what).toMatchObject({ cards: 1 });
});

test("no route answers with every node of the map, and a page read leaves no fold-time file", async () => {
  const base = await start();
  const every = ["a", "x:opt0", "what", "how"];
  // A read route is a GET route that is not the live channel or the client page.
  const reads = routes.filter((r) => !r.write && !r.matches && r.path.startsWith("/api/"));
  for (const route of reads) {
    if (route.path === "/api/live") continue;
    const res = await fetch(base + route.path);
    const text = res.ok ? await res.text() : "";
    const hits = every.filter((id) => text.includes(`"${id}"`) || text.includes(`data-id="${id}"`));
    expect(hits.length, route.path).toBeLessThan(every.length);
  }
  await fetch(`${base}/map/a`);
  await fetch(`${base}/api/card/a`);
  await fetch(`${base}/api/index`);
  const files = readdirSync(`${project.dir}/.werk`);
  expect(files.filter((f) => /fold|time/i.test(f))).toEqual([]);
});
