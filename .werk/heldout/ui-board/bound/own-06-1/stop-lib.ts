// Helpers of the held-out tests of ui-board/06: a plan card with a stop control, read and pressed in the page.
import type { Page } from "@playwright/test";
import { assert, planScript, until } from "./build-lib";
import { scriptWithBuilders } from "./plan-run-lib";

export const cardOf = (page: Page, id: string) => page.locator(`[data-plan-card="${id}"]`);
export const stopOf = (page: Page, id: string) => cardOf(page, id).locator('[data-action="stop"]');
export const stateOf = (page: Page, id: string) => cardOf(page, id).getAttribute("data-plan-state");
export const text = async (page: Page, id: string) => (await cardOf(page, id).innerText()).replace(/\s+/g, " ");

export async function waitState(page: Page, id: string, state: string, ms = 30000) {
  await page.waitForFunction(
    ([i, s]) => document.querySelector(`[data-plan-card="${i}"]`)?.getAttribute("data-plan-state") === s,
    [id, state],
    { timeout: ms },
  );
}

/** Presses the stop control of a plan card and answers its confirmation. */
export async function pressStop(page: Page, id: string, answer: "stop" | "keep") {
  await stopOf(page, id).click();
  const confirm = page.locator('[data-part="stop-confirm"]');
  await confirm.waitFor({ timeout: 10000 });
  await confirm.locator(`[data-answer="${answer}"]`).click();
}

/** Clicks a plan card's name area and reports whether a drawer shows the given text. */
export async function drawerText(page: Page, id: string, needle: RegExp) {
  await cardOf(page, id).locator('[data-part="plan-detail"]').click();
  const drawer = page.locator('[data-part="drawer"], [data-part="plan-drawer"]');
  try {
    await until("a drawer", async () => (await drawer.count()) > 0, 5000);
  } catch {
    return { opened: false, ok: false, shown: "" };
  }
  const shown = (await drawer.first().innerText()).replace(/\s+/g, " ");
  return { opened: true, ok: needle.test(shown), shown };
}

/** A plan script whose builders sleep, so a run stays in its merge loop. */
export function slowBuilders(cites: string) {
  const s = scriptWithBuilders(cites) as { roles: Record<string, { replies: unknown[] }> };
  const result = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };
  s.roles.builder = { replies: Array.from({ length: 12 }, () => [{ sleep: 120000 }, { event: result }]) };
  return s;
}

void assert;
void planScript;
