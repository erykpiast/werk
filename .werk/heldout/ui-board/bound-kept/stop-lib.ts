// Helpers of the held-out tests of ui-board/06: a detached plan process with the scripted fake agent, the plan card, and the stop dialog.
import type { Page } from "@playwright/test";
import { env, main, planScript, type Project } from "./lib";
import { setTarget } from "./plan-run-lib";

export { assert, browser, check, until, withServer } from "./ticket-lib";
export { planCardOf, drawerOf } from "./plan-drawer-lib";

const result = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };

/** Starts `plan app` or `plan app --run` as its own process group, as the board's build button does. */
export function startPlan(p: Project, withRun: boolean) {
  const proc = Bun.spawn([process.execPath, main, "plan", "app", ...(withRun ? ["--run", "--cap", "1"] : [])], {
    cwd: p.dir,
    env: env({ WERK_AGENT_SCRIPT: p.scriptPath }),
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    detached: true,
  });
  return {
    proc,
    pid: proc.pid,
    killGroup: (signal: NodeJS.Signals) => {
      try {
        process.kill(-proc.pid, signal);
      } catch {}
    },
  };
}

/** A plan whose spec writer works for a minute, so the plan card stays on creating. */
export function slowPlan(p: Project) {
  p.play(planScript("app", 60000));
}

/** A plan with a target and builders that work for a minute, so the merge loop stays alive. */
export function slowRun(p: Project) {
  setTarget(p);
  const s = planScript("app") as { roles: Record<string, unknown> };
  s.roles.builder = { replies: Array.from({ length: 12 }, () => [{ sleep: 60000 }, { event: result }]) };
  p.play(s);
}

export const stateOf = (page: Page, subtree = "app") =>
  page.locator(`[data-plan-card="${subtree}"]`).getAttribute("data-plan-state");

export async function openBoard(page: Page, url: string) {
  await page.goto(`${url}/board`);
  await page.locator('[data-plan-card="app"]').waitFor({ timeout: 20000 });
}

/** Waits until the plan has ended ok, the run lives, and the plan card shows building with a stop control. */
export async function buildingCard(p: Project, page: Page, url: string) {
  const { until } = await import("./lib");
  await until("a run start", () => p.events().some((e) => e.type === "run_started"), 60000);
  await until("a ticket building", () => p.events().some((e) => e.type === "ticket_moved" && e.to === "building"), 60000);
  await openBoard(page, url);
  const card = page.locator('[data-plan-card="app"]');
  await until("card shows building", async () => (await card.getAttribute("data-plan-state")) === "building", 20000);
  await card.locator('[data-action="stop"]').waitFor({ timeout: 10000 });
  return card;
}
