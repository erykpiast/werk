import { expect, test } from "bun:test";
import { formatSpan, liveStage, type StatusInput, stateTime, statusLine } from "./status-line";

const NOW = Date.parse("2026-11-14T12:00:00.000Z");
const HOURS_AGO_3 = "2026-11-14T09:00:00.000Z";

const input = (more: Partial<StatusInput> = {}): StatusInput => ({
  column: "ready",
  running: false,
  reason: "",
  blockers: [],
  failures: [],
  ...more,
});

/** The words build and pass name a pass only when written alone; the line names a pass by its label. */
const names = (text: string) => /\b(build|pass)\b/i.test(text);

test("a building ticket's line is blue and names the running stage by the pass label", () => {
  const line = statusLine(
    input({ column: "building", running: true, livePass: "1 - 3", since: HOURS_AGO_3 }),
    NOW,
  );
  expect(line.role).toBe("building");
  expect(line.first).toBe("Building 1 - 3: implement");
  expect(line.second).toContain("3 h");
  expect(names(`${line.first} ${line.second}`)).toBe(false);
});

test("a building ticket with no live session names the verdict stage, and one with no build says starting", () => {
  const verdict = statusLine(input({ column: "building", livePass: "2 - 1" }), NOW);
  expect(verdict.first).toBe("Building 2 - 1: verdict");
  expect(statusLine(input({ column: "building" }), NOW).first).toBe("Building: starting");
});

test("a blocked ticket's line is amber and names each open blocker with its state", () => {
  const line = statusLine(
    input({
      column: "blocked",
      reason: "waits on a",
      since: HOURS_AGO_3,
      blockers: [{ id: "a/1", column: "building" }, { id: "a/2" }, { id: "a/3", column: "done" }],
    }),
    NOW,
  );
  expect(line.role).toBe("blocked");
  expect(line.first).toBe("Blocked: waits on a/1 (building), a/2 (not on the board)");
  expect(line.second).toBe("waits on a. In blocked for 3 h.");
});

test("a blocked ticket whose blockers give no cause shows its reason", () => {
  const line = statusLine(input({ column: "blocked", reason: "needs a decision" }), NOW);
  expect(line.first).toBe("Blocked: needs a decision");
  expect(line.second).toBe("No blocker is open.");
  expect(statusLine(input({ column: "blocked" }), NOW).first).toBe(
    "Blocked: no reason was recorded",
  );
});

test("a capped ticket's line is red and names the label, the gate and the card", () => {
  const line = statusLine(
    input({
      since: HOURS_AGO_3,
      build: { number: 1, ended: "capped" },
      failures: [
        { label: "1 - 1", gate: { kind: "check", name: "lint" }, class: "code" },
        { label: "1 - 2", gate: { kind: "grader", card: "ui-filter-order" }, class: "judge" },
      ],
    }),
    NOW,
  );
  expect(line.role).toBe("failed");
  expect(line.first).toBe("Failed at 1 - 2: grader gap on #ui-filter-order");
  expect(line.second).toBe("Cause: judge. 1 - 1 stopped at lint. Failed 3 h ago.");
  expect(names(`${line.first} ${line.second}`)).toBe(false);
});

test("every gate reads in plain words, and a failure with no record still shows red", () => {
  const first = (gate?: Parameters<typeof statusLine>[0]["failures"][number]["gate"]) =>
    statusLine(
      input({ build: { number: 2, ended: "broken" }, failures: [{ label: "2 - 1", gate }] }),
      NOW,
    ).first;
  expect(first({ kind: "check", name: "typecheck" })).toBe("Failed at 2 - 1: check typecheck red");
  expect(first({ kind: "review", area: "tests", severity: "HIGH" })).toBe(
    "Failed at 2 - 1: HIGH review finding on tests",
  );
  expect(first({ kind: "merge" })).toBe("Failed at 2 - 1: merge conflict");
  expect(first({ kind: "silent" })).toBe("Failed at 2 - 1: silent session");
  expect(first({ kind: "looping" })).toBe("Failed at 2 - 1: looping session");
  expect(first({ kind: "broken" })).toBe("Failed at 2 - 1: broken step");
  expect(first()).toBe("Failed at 2 - 1: no gate recorded");

  const earlier = statusLine(
    input({
      build: { number: 1, ended: "stuck" },
      failures: [{ label: "1 - 1", gate: { kind: "grader", card: "c" } }, { label: "1 - 2" }],
    }),
    NOW,
  );
  expect(earlier.second).toBe("1 - 1 stopped at the grader on #c.");
  const merge = statusLine(
    input({
      build: { number: 1, ended: "stuck" },
      failures: [{ label: "1 - 1", gate: { kind: "merge" } }, { label: "1 - 2" }],
    }),
    NOW,
  );
  expect(merge.second).toBe("1 - 1 stopped at the merge.");
  const none = statusLine(
    input({ build: { number: 1, ended: "capped" }, since: HOURS_AGO_3 }),
    NOW,
  );
  expect(none.role).toBe("failed");
  expect(none.first).toBe("Failed: the ticket ended capped");
  expect(none.second).toBe("No failed run of the loop was recorded. Failed 3 h ago.");
});

test("the short words of a gate in the second line cover every kind", () => {
  const second = (gate: Parameters<typeof statusLine>[0]["failures"][number]["gate"]) =>
    statusLine(
      input({
        build: { number: 1, ended: "capped" },
        failures: [{ label: "1 - 1", gate }, { label: "1 - 2" }],
      }),
      NOW,
    ).second;
  expect(second({ kind: "review", area: "design", severity: "HIGH" })).toBe(
    "1 - 1 stopped at the design review.",
  );
  expect(second({ kind: "looping" })).toBe("1 - 1 stopped at a looping step.");
  expect(second(undefined)).toBe("1 - 1 stopped at an unknown gate.");
});

test("a done ticket's line is green and names the merge commit", () => {
  const line = statusLine(
    input({ column: "done", mergeCommit: "abcdef0123456", since: HOURS_AGO_3 }),
    NOW,
  );
  expect(line.role).toBe("done");
  expect(line.first).toBe("Done: merged as abcdef0");
  expect(line.second).toBe("Merged onto the main line. Done 3 h ago.");
  expect(statusLine(input({ column: "done" }), NOW).first).toBe("Done: merged");
});

test("a done ticket stays done even when its latest build ended capped earlier", () => {
  const line = statusLine(
    input({ column: "done", build: { number: 1, ended: "capped" }, mergeCommit: "c1c1c1c1" }),
    NOW,
  );
  expect(line.role).toBe("done");
});

test("ready and merging tickets use the neutral role and give their time", () => {
  const ready = statusLine(input({ since: HOURS_AGO_3 }), NOW);
  expect(ready.role).toBe("neutral");
  expect(ready.first).toBe("Ready: waits to be built");
  expect(ready.second).toBe("No session has started. In ready for 3 h.");
  const merging = statusLine(input({ column: "merging", since: HOURS_AGO_3 }), NOW);
  expect(merging.role).toBe("neutral");
  expect(merging.second).toContain("In merging for 3 h.");
  expect(statusLine(input({ column: "merging" }), NOW).second).not.toContain("In merging");
  expect(statusLine(input(), NOW).second).toBe("No session has started.");
  expect(names(`${ready.first} ${ready.second} ${merging.first} ${merging.second}`)).toBe(false);
});

test("a span is one short unit, and an unreadable or missing time gives none", () => {
  expect(formatSpan(10_000)).toBe("under 1 min");
  expect(formatSpan(5 * 60_000)).toBe("5 min");
  expect(formatSpan(26 * 3_600_000)).toBe("1 d");
  expect(stateTime(undefined, NOW)).toBeUndefined();
  expect(stateTime("not a time", NOW)).toBeUndefined();
  expect(stateTime("2026-11-14T13:00:00.000Z", NOW)).toBe("under 1 min");
  expect(stateTime(HOURS_AGO_3, NOW)).toBe("3 h");
});

test("a failed check gate names its issue count, and the live stage names the running step", () => {
  const line = statusLine(
    input({
      column: "ready",
      build: { number: 1, ended: "capped" },
      failures: [
        { label: "1 - 1", gate: { kind: "check", name: "lint", issues: 3 } },
        { label: "1 - 2", gate: { kind: "grader", card: "ui-filter-order" } },
      ],
    }),
    NOW,
  );
  expect(line.second).toContain("1 - 1 stopped at lint with 3 issues");
  const building = statusLine(
    input({ column: "building", running: false, livePass: "2 - 1", stage: "check" }),
    NOW,
  );
  expect(building.first).toBe("Building 2 - 1: check");
  const steps = [
    { run: "b1", step: "builder", startedAt: "1", endedAt: "2" },
    { run: "b1", step: "check lint", startedAt: "3" },
    { run: "b2", step: "grader", startedAt: "4" },
  ];
  expect(liveStage(steps, "b1")).toBe("check");
  expect(liveStage(steps, "b3")).toBeUndefined();
});
