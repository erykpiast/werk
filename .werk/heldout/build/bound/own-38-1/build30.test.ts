// Held-out steps of build/30: a build that ends outside its code, a run budget, a missing main line.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { foldBoard } from "../server/board/fold";
import { loadBoardEventTypes } from "../server/board/load-events";
import { loadEventTypes } from "../server/map/load-events";
import { openStore } from "../server/map/store";
import type { MachineFacts } from "../server/pipeline/machine-health";
import { startRun } from "../server/pipeline/run-loop";
import {
  EXHAUSTED_LINE, boardEvents, cleanup, git, plan30, runToEnd, ticketText, until,
} from "./lib30";
import type { Ctx } from "./lib30";

setDefaultTimeout(300000);
await loadBoardEventTypes();
await loadEventTypes();
afterAll(cleanup);

const columnOf = (c: Ctx, id: string) =>
  foldBoard(readFileSync(join(c.map, "board.jsonl"), "utf8")).board.tickets.get(id)?.column;
const reasonOf = (c: Ctx, id: string) =>
  foldBoard(readFileSync(join(c.map, "board.jsonl"), "utf8")).board.tickets.get(id)?.reason;
const buildsOf = (c: Ctx, id: string) =>
  boardEvents(c).filter((e) => e.type === "build_started" && e.id === id);
const endsOf = (c: Ctx, id: string) => {
  const mine = new Set(buildsOf(c, id).map((e) => e.build));
  return boardEvents(c).filter((e) => e.type === "build_ended" && mine.has(e.build));
};

const unhealthy: MachineFacts = { load1: 99, cpus: 4, processes: 10, processLimit: 1000 };
const healthy: MachineFacts = { load1: 0.1, cpus: 4, processes: 10, processLimit: 1000 };

/** Runs the merge loop in this process, with the environment of the project and a machine we steer. */
function inProcess(c: Ctx, facts: () => MachineFacts) {
  Object.assign(process.env, c.env);
  return openStore(c.map).then((map) =>
    startRun({
      subtree: "app",
      target: c.target,
      cap: 5,
      parallel: 3,
      map,
      machine: async () => facts(),
    }),
  );
}

describe("30", () => {
  test("30.1 a build ended on its free-pass ceiling is built again when the machine is healthy", async () => {
    const flag = join(process.env.TMPDIR ?? "/tmp", `b30-1-flag-${process.pid}-${Date.now()}`);
    process.env.HEALTHY_FLAG = flag;
    const makefile = `test:\n\t@if [ ! -f "$(HEALTHY_FLAG)" ]; then echo "${EXHAUSTED_LINE}"; exit 1; fi; ls *.txt >/dev/null\n`;
    const c = await plan30("b30-1", makefile, [{ n: 1, text: ticketText({ touches: "one" }) }]);
    let facts = unhealthy;
    const handle = await inProcess(c, () => facts);
    await until("the first build ended", () => endsOf(c, "app/1").length === 1, 120000);
    expect(String(endsOf(c, "app/1")[0]?.reason)).toContain("free-pass ceiling");
    // The plan view: the first build is ended and the ticket waits.
    const state = foldBoard(readFileSync(join(c.map, "board.jsonl"), "utf8")).board;
    const first = Object.values(state.builds ?? {}).find((b) => b.ticket === "app/1");
    expect(first?.ended).toBeDefined();
    // The machine is not healthy: no second build starts.
    await Bun.sleep(4000);
    expect(buildsOf(c, "app/1")).toHaveLength(1);
    expect(columnOf(c, "app/1")).not.toBe("done");
    // The machine turns healthy and the exhausted state passes.
    writeFileSync(flag, "ok\n");
    facts = healthy;
    const flipped = Date.now();
    await until("a second build starts", () => buildsOf(c, "app/1").length === 2, 40000);
    expect(Date.now() - flipped).toBeLessThanOrEqual(31000);
    const result = await handle.done;
    expect(result.how).toBe("finished");
    expect(columnOf(c, "app/1")).toBe("done");
    expect(result.merged).toContain("app/1");
    const ended = boardEvents(c).find((e) => e.type === "run_ended");
    expect(ended?.how).toBe("finished");
    expect(endsOf(c, "app/1")[1]?.result).toBe("green");
    expect(existsSync(flag)).toBe(true);
  });

  test("30.2 a ticket whose builds end outside its code three times parks and the others go on", async () => {
    const makefile = `test:\n\t@ls *.txt >/dev/null 2>&1 || (echo NOT_OK_YET; exit 1)\nexhaust:\n\t@echo "${EXHAUSTED_LINE}"; exit 1\n`;
    const c = await plan30("b30-2", makefile, [
      { n: 1, text: ticketText({ touches: "slow", check: "exhaust" }) },
      { n: 2, text: ticketText({ touches: "fast" }) },
    ]);
    const handle = await inProcess(c, () => healthy);
    const result = await handle.done;
    expect(buildsOf(c, "app/1")).toHaveLength(3);
    expect(columnOf(c, "app/1")).toBe("blocked");
    expect(reasonOf(c, "app/1")).toStartWith("stuck:");
    expect(reasonOf(c, "app/1")?.length).toBeGreaterThan("stuck:".length + 5);
    expect(columnOf(c, "app/2")).toBe("done");
    expect(result.merged).toContain("app/2");
    const ended = boardEvents(c).find((e) => e.type === "run_ended");
    expect(ended).toBeDefined();
    expect(ended?.parked.map((p: { id: string }) => p.id)).toEqual(["app/1"]);
  });

  test("30.3 a run with a budget starts no build past it and lets the build in flight merge", async () => {
    const cost3 = { type: "result", total_cost_usd: 3, usage: { input_tokens: 1, output_tokens: 1 } };
    // The build of app/2 is slower than the build of app/1; each pass costs 3 dollars.
    const builder = [
      {
        run: {
          command:
            'case "$(git branch --show-current)" in *app/2) sleep 6;; esac; touch "$(basename "$PWD").txt"',
        },
      },
      { event: cost3 },
    ];
    const c = await plan30(
      "b30-3",
      "test:\n\t@ls *.txt >/dev/null 2>&1 || (echo NOT_OK_YET; exit 1)\n",
      [1, 2, 3].map((n) => ({ n, text: ticketText({ touches: `mod${n}` }) })),
      builder,
    );
    const r = await runToEnd(c, ["run", "app", "--budget", "2"], { WERK_BUILD_PARALLEL: "2" });
    const ev = boardEvents(c);
    expect(buildsOf(c, "app/1")).toHaveLength(1);
    expect(buildsOf(c, "app/2")).toHaveLength(1);
    // A and B were building at the same time.
    const a = buildsOf(c, "app/1")[0]?.build;
    const aEnd = ev.findIndex((e) => e.type === "build_ended" && e.build === a);
    const bStart = ev.findIndex((e) => e.type === "build_started" && e.id === "app/2");
    expect(bStart).toBeLessThan(aEnd);
    expect(buildsOf(c, "app/3")).toHaveLength(0);
    expect(columnOf(c, "app/1")).toBe("done");
    expect(columnOf(c, "app/2")).toBe("done");
    expect(columnOf(c, "app/3")).toBe("ready");
    const ended = ev.find((e) => e.type === "run_ended");
    expect(String(ended?.reason).toLowerCase()).toContain("budget");
    // The digest lists C as not built.
    expect(JSON.stringify(ended) + r.out).toContain("app/3");
  });

  test("30.4 a target whose main line was deleted stops the run", async () => {
    const c = await plan30("b30-4", "test:\n\t@true\n", [{ n: 1, text: ticketText({ touches: "one" }) }]);
    git(c.target, "checkout", "--quiet", "-b", "other");
    git(c.target, "branch", "-D", "main");
    const r = await runToEnd(c, ["run", "app"]);
    expect(r.out + r.err).toMatch(/no main line|main line.*(missing|gone|deleted)/i);
    expect(buildsOf(c, "app/1")).toHaveLength(0);
    const ended = boardEvents(c).find((e) => e.type === "run_ended");
    expect(ended).toBeDefined();
    expect(r.code).not.toBe(0);
    expect(columnOf(c, "app/1")).toBe("ready");
  });

  test("30.5 a budget that is not a dollar amount is refused", async () => {
    const c = await plan30("b30-5", "test:\n\t@true\n", [{ n: 1, text: ticketText({ touches: "one" }) }]);
    const r = await runToEnd(c, ["run", "app", "--budget", "five dollars"]);
    expect(r.code).not.toBe(0);
    expect(r.err.toLowerCase()).toContain("budget");
    expect(r.err.toLowerCase()).toContain("dollar");
    expect(boardEvents(c).filter((e) => e.type === "build_started")).toHaveLength(0);
    expect(columnOf(c, "app/1")).toBe("ready");
  });
});
