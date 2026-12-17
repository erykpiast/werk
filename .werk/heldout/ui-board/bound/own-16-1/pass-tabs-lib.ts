// Helpers of the held-out tests of ui-board/15: a ticket with builds, pass records and pipeline steps, and its page.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "./lib";
import { hoursAgo, planAt, stamp, ticketUrl } from "./line-lib";

export { assert, browser, check, hoursAgo, planAt, stamp, ticketUrl, withServer } from "./line-lib";

export const rgb = (css: string) => (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number) as [number, number, number];

export function pipeline(p: Project, ...lines: object[]) {
  const dir = join(p.dir, ".werk");
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, "pipeline.jsonl"), `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
}

export const buildStart = (build: string, id: string, at: string) => ({ type: "build_started", build, id, pid: process.pid, cap: 5, stamp, at });
export const record = (build: string, pass: number, result: "red" | "green", at: string) =>
  result === "red"
    ? { type: "pass_recorded", build, pass, result, gate: { kind: "check", name: "lint" }, class: "code", at }
    : { type: "pass_recorded", build, pass, result, at };
export const buildEnd = (build: string, at: string) => ({ type: "build_ended", build, result: "capped", reason: "cap", at });

export async function tabs(page: import("@playwright/test").Page) {
  await page.locator('[data-part="pass-tabs"], [data-part="passes-empty"]').first().waitFor({ timeout: 20000 });
  return page.locator('[data-part="pass-tab"]');
}
void hoursAgo; void planAt; void ticketUrl;
