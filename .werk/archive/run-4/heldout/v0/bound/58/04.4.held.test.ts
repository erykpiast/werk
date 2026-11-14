import { expect, test } from "bun:test";
import { withMap, werk } from "./bind-lib.ts";
import { both } from "./held-lib.ts";

test("04.4 words of a ghost do not change by retitle or edit", () =>
  withMap(async (dir) => {
    await werk(dir, "add", "grace-period", "--title", "Grace period");
    const r = await werk(dir, "retitle", "grace-period", "Grace period is seven days");
    expect(r.code).toBe(1);
    expect(both(r)).toMatch(/discard it and propose it again/);
    const e = await werk(dir, "edit", "grace-period", "--body", "New body.");
    expect(e.code).toBe(1);
    expect(both(e)).toMatch(/discard it and propose it again/);
  }));
