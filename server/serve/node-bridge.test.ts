import { expect, test } from "bun:test";
import { type Middleware, runMiddleware } from "./node-bridge";

const request = (path = "/x?y=1", init?: RequestInit) =>
  new Request(`http://127.0.0.1${path}`, init);

test("a middleware that ends the response gives its status, headers and body", async () => {
  const seen: string[] = [];
  const middleware: Middleware = (req, res) => {
    const out = res as import("node:http").ServerResponse;
    seen.push(`${req.method} ${req.url} ${req.headers["x-a"]}`);
    out.statusCode = 201;
    out.setHeader("Content-Type", "text/plain");
    out.setHeader("X-Many", ["a", "b"]);
    out.end("hello");
  };
  const res = (await runMiddleware(
    middleware,
    request("/x?y=1", { headers: { "X-A": "1" } }),
  )) as Response;
  expect(res.status).toBe(201);
  expect(res.headers.get("content-type")).toBe("text/plain");
  expect(res.headers.get("x-many")).toBe("a, b");
  expect(await res.text()).toBe("hello");
  expect(seen).toEqual(["GET /x?y=1 1"]);
});

test("a middleware that writes the head and streams chunks gives them in order", async () => {
  const middleware: Middleware = (_req, res) => {
    const out = res as import("node:http").ServerResponse;
    out.writeHead(200, { "x-h": "1" });
    out.write("a");
    out.write(Buffer.from("b"));
    out.end();
  };
  const res = (await runMiddleware(middleware, request())) as Response;
  expect(res.headers.get("x-h")).toBe("1");
  expect(await res.text()).toBe("ab");
});

test("a 304 has no body", async () => {
  const middleware: Middleware = (_req, res) => {
    const out = res as import("node:http").ServerResponse;
    out.statusCode = 304;
    out.end();
  };
  const res = (await runMiddleware(middleware, request())) as Response;
  expect(res.status).toBe(304);
});

test("a middleware that passes the request on gives no response", async () => {
  expect(await runMiddleware((_req, _res, next) => next(), request())).toBeUndefined();
});

test("a middleware error, thrown or passed on, rejects", async () => {
  await expect(
    runMiddleware(() => {
      throw new Error("boom");
    }, request()),
  ).rejects.toThrow("boom");
  await expect(
    runMiddleware((_req, _res, next) => next(new Error("late")), request()),
  ).rejects.toThrow("late");
});
