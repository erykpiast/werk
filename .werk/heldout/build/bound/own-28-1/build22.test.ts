// Held-out steps of build/22: the money lines of a build. Real `werk build` and `werk run` processes
// with the scripted agent; each builder pass costs a set amount.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { foldBoard } from "../server/board/fold";
import { loadBoardEventTypes } from "../server/board/load-events";
import { loadEventTypes } from "../server/map/load-events";
import { boardEvents, buildCap, cleanup, costed, greens, launches, seedBuild } from "./lib22";
import { runToEnd } from "./lib27";

setDefaultTimeout(240000);
await loadBoardEventTypes();
await loadEventTypes();
afterAll(cleanup);

const flags = (c: Parameters<typeof boardEvents>[0]) =>
  boardEvents(c).filter((e) => e.type === "ticket_over_budget");
const builderLaunches = (c: Parameters<typeof launches>[0]) =>
  launches(c).filter((l) => l.role === "builder" && l.type === "launch").length;
const lastBuild = (c: Parameters<typeof boardEvents>[0]) =>
  boardEvents(c).filter((e) => e.type === "build_ended").at(-1);

describe("22", () => {
  test("22.1 a ticket over the early line is flagged once and keeps building", async () => {
    // Totals after each pass: 12, 23, 31.
    const c = await costed("b22-1", [12, 11, 8, 1]);
    const r = buildCap(c, "4");
    // No other ticket is green, so the early line of 20 dollars holds.
    const ev = flags(c);
    expect(ev).toHaveLength(1);
    // The flag came with the second pass: the total then was 23.
    expect(ev[0]?.spent).toBeCloseTo(23);
    expect(ev[0]?.line).toBeCloseTo(20);
    // The build went on past the third pass, to a fourth builder launch.
    expect(builderLaunches(c)).toBe(4);
    expect(lastBuild(c)?.reason ?? r.err + r.out).not.toContain("money ceiling");
  });

  test("22.2 with five green tickets the line is three times their median total", async () => {
    const c = await costed("b22-2", [29, 2, 1]);
    await greens(c, [4, 6, 10, 12, 50]);
    const r = buildCap(c, "3");
    const ev = flags(c);
    expect(ev).toHaveLength(1);
    // 29 is under 30; the flag came with the next pass, at 31.
    expect(ev[0]?.spent).toBeCloseTo(31);
    expect(ev[0]?.line).toBeCloseTo(30);
    expect(builderLaunches(c)).toBe(3);
    expect(lastBuild(c)?.reason ?? r.err + r.out).not.toContain("money ceiling");
  });

  test("22.3 a ticket over ten times the median stops and the run parks it", async () => {
    // A first build of the ticket cost 60 dollars; the next pass costs 41, so the total is 101.
    const c = await costed("b22-3", [41, 1, 1]);
    await greens(c, [4, 6, 10, 12, 50]);
    await seedBuild(c, "app/1", "app1-first", 60, "capped");
    const r = await runToEnd(c, ["run", "app"]);
    const mine = new Set(
      boardEvents(c).filter((e) => e.type === "build_started" && e.id === "app/1" && e.build !== "app1-first").map((e) => e.build),
    );
    const ended = boardEvents(c).filter((e) => e.type === "build_ended" && mine.has(e.build));
    expect(ended).toHaveLength(1);
    expect(ended[0]?.reason).toContain("money ceiling");
    expect(flags(c)).toHaveLength(1);
    expect(builderLaunches(c)).toBe(1);
    const t = foldBoard(readFileSync(join(c.map, "board.jsonl"), "utf8")).board.tickets.get("app/1");
    expect(t?.column).toBe("blocked");
    expect(t?.reason).toContain("money ceiling");
    expect(r.out + r.err).toContain("app/1");
  });

  test("22.4 the project settings change the early line and the multiples", async () => {
    const c = await costed("b22-4", [6, 1, 1], {
      WERK_BUDGET_EARLY_LINE: "5",
      WERK_BUDGET_FLAG_MULTIPLE: "2",
      WERK_BUDGET_STOP_MULTIPLE: "4",
    });
    const r = buildCap(c, "3");
    const ev = flags(c);
    expect(ev).toHaveLength(1);
    expect(ev[0]?.spent).toBeCloseTo(6);
    expect(ev[0]?.line).toBeCloseTo(5);
    // The stop line is 5 * 4 / 2 = 10: 6 dollars does not stop the build.
    expect(builderLaunches(c)).toBe(3);
    expect(lastBuild(c)?.reason ?? r.err + r.out).not.toContain("money ceiling");
  });

  test("22.5 a total of 41 dollars over a median of 10 ends the build with the money ceiling", async () => {
    const c = await costed("b22-5", [41, 1]);
    await greens(c, [10, 10, 10, 10, 10]);
    const r = buildCap(c, "5");
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toContain("money ceiling");
    expect(lastBuild(c)?.reason).toContain("money ceiling");
    expect(builderLaunches(c)).toBe(1);
  });
});
