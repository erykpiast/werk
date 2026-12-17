// Helpers of the held-out tests of ui-board/09: a plan of the subtree "app" that creates, and its planning marker on the root card.
import type { Page } from "@playwright/test";
import type { Project } from "./lib";

export { assert, browser, check, until, withServer } from "./ticket-lib";

export const stamp = { commit: "abc" };
export const marker = (page: Page) => page.locator('[data-part="planning-marker"]');

/** A plan of `subtree` that creates, with a live process (the test's own) and a current step. */
export function creatingPlan(p: Project, step = "writing the spec", subtree = "app") {
  p.append(
    { type: "plan_started", plan: "plan-mk", subtree, pid: process.pid, stamp },
    ...(step ? [{ type: "plan_stepped", plan: "plan-mk", step }] : []),
  );
}
export const endPlan = (p: Project) =>
  p.append({ type: "plan_ended", plan: "plan-mk", how: "ok", reason: "test over" });
