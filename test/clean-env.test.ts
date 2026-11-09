import { expect, test } from "bun:test";
import { assertFakeFirst, cleanEnv, fakeIsFirst } from "./clean-env";

const fake = "/repo/test/fake-bin";

test("removes every setting that starts with a removed prefix and keeps the rest", () => {
  const env = cleanEnv(
    {
      WERK_LOG: "a",
      WERK_NEW_THING: "b",
      AGENT_X: "c",
      CLAUDECODE: "1",
      CLAUDE_CONFIG_DIR: "d",
      ANTHROPIC_API_KEY: "e",
      GIT_DIR: "f",
      GIT_AUTHOR_NAME: "g",
      KEEP: "yes",
      UNDEF: undefined,
      PATH: "/usr/bin",
      HOME: "/Users/real",
    },
    "/tmp/home",
    fake,
  );
  expect(env).toEqual({ KEEP: "yes", PATH: `${fake}:/usr/bin`, HOME: "/tmp/home" });
});

test("puts the fake first once, even when it is already on the list", () => {
  const env = cleanEnv({ PATH: `/bin:${fake}:/usr/bin:` }, "/h", fake);
  expect(env.PATH).toBe(`${fake}:/bin:/usr/bin`);
});

test("builds a list when there was no PATH", () => {
  expect(cleanEnv({}, "/h", fake).PATH).toBe(fake);
});

test("fakeIsFirst is true only for the first entry", () => {
  expect(fakeIsFirst(`${fake}:/bin`, fake)).toBe(true);
  expect(fakeIsFirst(`/bin:${fake}`, fake)).toBe(false);
  expect(fakeIsFirst(undefined, fake)).toBe(false);
});

test("assertFakeFirst throws a clear error when the fake is not first", () => {
  expect(() => assertFakeFirst(`/bin:${fake}`, fake)).toThrow(
    "not first on the program search list",
  );
  expect(() => assertFakeFirst(`${fake}:/bin`, fake)).not.toThrow();
});

test("keeps the base folder settings of a held-out run", () => {
  const env = cleanEnv(
    { WERK_HELDOUT_BASE: "/b", WERK_HELDOUT_TREE: "/t", WERK_LOG: "x" },
    "/h",
    fake,
  );
  expect(env.WERK_HELDOUT_BASE).toBe("/b");
  expect(env.WERK_HELDOUT_TREE).toBe("/t");
  expect(env.WERK_LOG).toBeUndefined();
});
