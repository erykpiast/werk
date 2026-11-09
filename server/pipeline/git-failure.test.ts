import { describe, expect, test } from "bun:test";
import { classifyFailure, retrySettings } from "./git-failure";

describe("classifyFailure", () => {
  test("reads a start error code as a resource failure", () => {
    for (const code of ["EAGAIN", "EMFILE", "ENFILE", "ENOMEM"]) {
      expect(classifyFailure({ code })).toBe("resource");
    }
  });

  test("reads git's own resource texts as resource failures", () => {
    expect(
      classifyFailure({
        stderr: "fatal: cannot fork() for rev-list: Resource temporarily unavailable",
      }),
    ).toBe("resource");
    expect(
      classifyFailure({ stderr: "error: unable to create thread: Cannot allocate memory" }),
    ).toBe("resource");
    expect(classifyFailure({ stderr: "fatal: Too many open files" })).toBe("resource");
  });

  test("reads a lock text as a lock failure", () => {
    expect(
      classifyFailure({ stderr: "fatal: Unable to create '/r/.git/index.lock': File exists." }),
    ).toBe("lock");
    expect(classifyFailure({ stderr: "error: cannot lock ref 'refs/heads/x'" })).toBe("lock");
  });

  test("reads anything else as other", () => {
    expect(classifyFailure({ stderr: "fatal: not a git repository" })).toBe("other");
    expect(classifyFailure({ code: "ENOENT" })).toBe("other");
    expect(classifyFailure({})).toBe("other");
  });
});

describe("retrySettings", () => {
  test("defaults to four retries over about 12 seconds", () => {
    const s = retrySettings({});
    expect(s.retries).toBe(4);
    expect(s.retries * s.pauseMs).toBe(12000);
  });

  test("reads the werk-prefixed settings and ignores bad values", () => {
    expect(retrySettings({ WERK_GIT_RETRIES: "2", WERK_GIT_PAUSE_MS: "5" })).toEqual({
      retries: 2,
      pauseMs: 5,
    });
    expect(retrySettings({ WERK_GIT_RETRIES: "x", WERK_GIT_PAUSE_MS: "-1" })).toEqual({
      retries: 4,
      pauseMs: 3000,
    });
  });
});
