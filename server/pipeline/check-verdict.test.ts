import { expect, test } from "bun:test";
import { type Attempt, checkEnv, decide, judgeAttempt } from "./check-verdict";

const attempt = (over: Partial<Attempt>): Attempt => ({
  exitCode: 1,
  timedOut: false,
  output: "",
  ...over,
});

test("a check env drops every WERK_ setting and keeps the rest", () => {
  const env = checkEnv({ WERK_LOG: "/real", WERK_ROLE: "builder", PATH: "/bin", HOME: undefined });
  expect(env).toEqual({ PATH: "/bin" });
});

test("a check env carries the tree's ports", () => {
  const env = checkEnv({ WERK_PORT_FIRST: "1", PATH: "/bin" }, { first: 41200, last: 41299 });
  expect(env).toEqual({ PATH: "/bin", WERK_PORT_FIRST: "41200", WERK_PORT_LAST: "41299" });
});

test("judging an attempt", () => {
  expect(judgeAttempt(attempt({ exitCode: 0 }))).toEqual({ result: "green" });
  expect(judgeAttempt(attempt({}))).toEqual({ result: "red", infra: false });
  expect(judgeAttempt(attempt({ timedOut: true, exitCode: null }))).toEqual({
    result: "red",
    infra: true,
  });
  expect(judgeAttempt(attempt({ startError: "ENOENT", exitCode: null }))).toEqual({
    result: "red",
    infra: true,
  });
  expect(judgeAttempt(attempt({ exitCode: null }))).toEqual({ result: "red", infra: true });
  expect(
    judgeAttempt(attempt({ exitCode: 2, output: "make: *** No rule to make target 'x'.  Stop." })),
  ).toEqual({ result: "red", infra: true });
  expect(
    judgeAttempt(attempt({ exitCode: 2, output: "make: *** [Makefile:3: t] Error 127" })),
  ).toEqual({ result: "red", infra: true });
});

test("red then green on the rerun is green with the cause flaky", async () => {
  const done = await decide(attempt({}), async () => attempt({ exitCode: 0 }));
  expect(done.verdict).toEqual({ result: "green", cause: "flaky" });
  expect(done.attempts).toHaveLength(2);
});

test("red then red stays red and has no cause", async () => {
  const done = await decide(attempt({}), async () => attempt({}));
  expect(done.verdict).toEqual({ result: "red" });
});

test("infrastructure runs once", async () => {
  let reruns = 0;
  const done = await decide(attempt({ timedOut: true, exitCode: null }), async () => {
    reruns += 1;
    return attempt({ exitCode: 0 });
  });
  expect(done.verdict).toEqual({ result: "red", cause: "infra" });
  expect(reruns).toBe(0);
});

test("green runs once", async () => {
  const done = await decide(attempt({ exitCode: 0 }), async () => {
    throw new Error("no rerun");
  });
  expect(done.verdict).toEqual({ result: "green" });
});
