// Helpers of the held-out tests of ui-board/13: tickets in every state, written to the board log, and a page on a ticket's full view.
import { assert, browser, check, file, plan, writeTicketFile, withServer } from "./ticket-lib";
import type { Project } from "./lib";

export { assert, browser, check, withServer };

export const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
export const stamp = { commit: "c0ffee0", tree: "t0" };
export const ticketUrl = (url: string, id: string) => `${url}/board/${encodeURIComponent(id)}`;

/** Plans a ticket with a file, at a time. */
export function planAt(p: Project, id: string, title: string, blocked: string[] = [], at?: string) {
  p.append({ type: "ticket_planned", id, title, blocked_by: blocked, cards: { "ui-board": 1 }, ...(at ? { at } : {}) });
  writeTicketFile(p, id, file(title, { blocked: blocked.join(", ") }));
}

/**
 * app/1 failed: the first build ended capped, pass 1 red at lint, pass 2 red at the grader on `card`.
 * The ticket moved to ready 3 h ago and the build ended 4 h ago, so a time read from the wrong event shows.
 */
export function failedTicket(p: Project, card = "ui-filter-order", id = "app/1") {
  planAt(p, id, "A failed ticket", [], hoursAgo(9));
  p.append(
    { type: "ticket_moved", id, to: "building", at: hoursAgo(8) },
    { type: "build_started", build: "fb1", id, pid: 1, cap: 2, stamp },
    { type: "pass_recorded", build: "fb1", pass: 1, result: "red", gate: { kind: "check", name: "lint", issues: 3 }, class: "code", at: hoursAgo(7) },
    { type: "pass_recorded", build: "fb1", pass: 2, result: "red", gate: { kind: "grader", card }, class: "judge", at: hoursAgo(5) },
    { type: "build_ended", build: "fb1", result: "capped", reason: "cap", at: hoursAgo(4) },
    { type: "ticket_moved", id, to: "ready", reason: "capped", at: hoursAgo(3) },
  );
}

export async function lineOf(page: import("@playwright/test").Page) {
  const line = page.locator('[data-part="status-line"]');
  await line.waitFor({ timeout: 20000 });
  return {
    role: await line.getAttribute("data-role"),
    first: (await line.locator('[data-part="status-first"]').innerText()).trim(),
    second: (await line.locator('[data-part="status-second"]').innerText()).trim(),
    chip: (await page.locator('[data-part="state-chip"]').innerText()).trim(),
    chipState: await page.locator('[data-part="state-chip"]').getAttribute("data-state"),
  };
}

export const noPassName = (text: string) => !/\b(build|pass)\b/i.test(text);
void browser; void check; void plan;
