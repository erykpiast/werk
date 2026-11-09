import { expect, test } from "bun:test";
import { createPortPool, DEFAULT_BLOCK, portEnv } from "./ports";

test("two live trees get ranges that do not overlap", () => {
  const pool = createPortPool({ first: 41000, last: 41999 });
  const a = pool.allocate("a");
  const b = pool.allocate("b");
  expect(a).toEqual({ first: 41000, last: 41099 });
  expect(b).toEqual({ first: 41100, last: 41199 });
  expect(b.last - b.first + 1).toBe(DEFAULT_BLOCK);
});

test("a tree that asks again keeps its range", () => {
  const pool = createPortPool();
  expect(pool.allocate("a")).toBe(pool.allocate("a"));
});

test("a removed tree's range is given out again", () => {
  const pool = createPortPool({ first: 100, last: 399 });
  pool.allocate("a");
  const b = pool.allocate("b");
  pool.release("a");
  expect(pool.allocate("c")).toEqual({ first: 100, last: 199 });
  expect(pool.held().get("b")).toEqual(b);
  pool.release("nobody");
});

test("a full pool refuses a new tree", () => {
  const pool = createPortPool({ first: 100, last: 299 });
  pool.allocate("a");
  pool.allocate("b");
  expect(() => pool.allocate("c")).toThrow("No free range");
});

test("the range goes into the environment as a first and a last port", () => {
  expect(portEnv({ first: 41200, last: 41299 })).toEqual({
    WERK_PORT_FIRST: "41200",
    WERK_PORT_LAST: "41299",
  });
});
