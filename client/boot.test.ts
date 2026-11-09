import { afterEach, expect, test } from "bun:test";
import {
  bootPlace,
  loadBoard,
  loadIndex,
  loadPlace,
  projectName,
  sendWrite,
  tokenOf,
} from "./boot";
import { storageKey } from "./place";

afterEach(() => window.history.replaceState(null, "", "/"));

const storeWith = (value: string | null) => ({ getItem: () => value });

test("the project name comes from the page's meta tag", () => {
  document.head.innerHTML = '<meta name="werk-project" content="shop">';
  expect(projectName(document)).toBe("shop");
  document.head.innerHTML = "";
  expect(projectName(document)).toBe("");
});

test("the bare address is replaced by the stored card before the first draw", () => {
  window.history.replaceState(null, "", "/");
  const start = bootPlace(window, storeWith("checkout"), "shop");
  expect(start).toEqual({ place: { kind: "card", id: "checkout" }, restored: true });
  expect(window.location.pathname).toBe("/map/checkout");
});

test("the bare address opens the home when nothing is stored", () => {
  window.history.replaceState(null, "", "/");
  bootPlace(window, storeWith(null), "shop");
  expect(window.location.pathname).toBe("/map");
});

test("an address that names a card stays as it is, and the key holds the project", () => {
  const asked: string[] = [];
  window.history.replaceState(null, "", "/map/other");
  const start = bootPlace(
    window,
    {
      getItem: (key) => {
        asked.push(key);
        return "checkout";
      },
    },
    "shop",
  );
  expect(start.place).toEqual({ kind: "card", id: "other" });
  expect(window.location.pathname).toBe("/map/other");
  expect(asked).toEqual([storageKey("shop")]);
});

test("loadPlace reads the home or a card, and a 404 is a missing card", async () => {
  const urls: string[] = [];
  const get = (async (url: string) => {
    urls.push(url);
    return url.includes("gone")
      ? new Response("nf", { status: 404 })
      : url.includes("boom")
        ? new Response("x", { status: 500 })
        : new Response("<p>ok</p>");
  }) as unknown as typeof fetch;
  expect(await loadPlace({ kind: "home" }, get)).toEqual({ status: "ok", html: "<p>ok</p>" });
  expect(await loadPlace({ kind: "card", id: "gone" }, get)).toEqual({
    status: "missing",
    html: "nf",
  });
  await expect(loadPlace({ kind: "card", id: "boom" }, get)).rejects.toThrow("500");
  expect(urls[0]).toBe("/api/home");
});

test("the index read asks the index address and returns its JSON, and a failure throws", async () => {
  const seen: string[] = [];
  const get = (async (url: string) => {
    seen.push(url);
    return new Response(JSON.stringify({ nodes: [], counts: {} }), { status: 200 });
  }) as unknown as typeof fetch;
  expect(await loadIndex(get)).toEqual({ nodes: [], counts: {} });
  expect(seen).toEqual(["/api/index"]);
  const bad = (async () => new Response("", { status: 500 })) as unknown as typeof fetch;
  await expect(loadIndex(bad)).rejects.toThrow();
});

test("the token is read from the meta tag, and a write carries it as a header", async () => {
  const doc = {
    querySelector: (selector: string) =>
      selector === 'meta[name="werk-token"]' ? { getAttribute: () => "tok" } : null,
  };
  expect(tokenOf(doc as never)).toBe("tok");
  expect(tokenOf({ querySelector: () => null })).toBe("");
  const seen: { path: string; init: RequestInit }[] = [];
  const post = (async (path: string, init: RequestInit) => {
    seen.push({ path, init });
    return new Response("{}");
  }) as unknown as typeof fetch;
  expect(await sendWrite("tok", "/api/remove/a", { reparent: true }, post)).toEqual({ ok: true });
  expect(seen[0]?.init.method).toBe("POST");
  expect((seen[0]?.init.headers as Record<string, string> | undefined)?.["x-werk-token"]).toBe(
    "tok",
  );
  expect(seen[0]?.init.body).toBe('{"reparent":true}');
});

test("a refused write answers the server's reason, or the status when there is none", async () => {
  const refuse = (body: string) =>
    (async () => new Response(body, { status: 409 })) as unknown as typeof fetch;
  expect(await sendWrite("t", "/p", undefined, refuse('{"error":"no"}'))).toEqual({
    ok: false,
    error: "no",
  });
  expect(await sendWrite("t", "/p", undefined, refuse("oops"))).toEqual({
    ok: false,
    error: "the write failed: 409",
  });
});

test("the board read answers the JSON view, and a failed read throws", async () => {
  const view = { columns: ["ready"], tickets: [] };
  const get = (async (url: string) => {
    expect(url).toBe("/api/board");
    return new Response(JSON.stringify(view));
  }) as unknown as typeof fetch;
  expect(await loadBoard(get)).toEqual(view as never);
  const bad = (async () => new Response("no", { status: 500 })) as unknown as typeof fetch;
  await expect(loadBoard(bad)).rejects.toThrow();
});
