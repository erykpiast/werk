// Helpers of the held-out tests of ui-board/16: a ticket whose passes ran pipeline steps, and the boxes of a selected pass.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { Project } from "./lib";
import { hoursAgo, planAt, stamp, ticketUrl } from "./line-lib";

export { assert, browser, check, hoursAgo, planAt, stamp, ticketUrl, withServer } from "./line-lib";
export { until } from "./lib";

const NO_COST = { usd: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
export const BASE_TIME = Date.parse("2026-11-09T10:00:00.000Z");
export const at = (s: number) => new Date(BASE_TIME + s * 1000).toISOString();

export function pipeline(p: Project, ...lines: object[]) {
  const dir = join(p.dir, ".werk");
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, "pipeline.jsonl"), `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
}

export function detailFile(p: Project, name: string, text: string) {
  mkdirSync(join(p.dir, ".werk", "checks"), { recursive: true });
  writeFileSync(join(p.dir, ".werk", "checks", name), text);
  return `checks/${name}`;
}

export type StepSpec = {
  run: string;
  pass: number;
  step: string;
  from: number;
  to: number;
  result?: string;
  gate?: string;
  cause?: string;
  detail?: string;
};

/** A started and an ended event of one step, at second offsets from a fixed time. */
export function stepEvents(s: StepSpec): object[] {
  const stepId = `${s.run}-p${s.pass}-${s.step.replace(/\W+/g, "-")}`;
  return [
    { type: "step_started", run: s.run, stepId, step: s.step, pass: s.pass, at: at(s.from) },
    {
      type: "step_ended",
      run: s.run,
      stepId,
      at: at(s.to),
      wallMs: (s.to - s.from) * 1000,
      cost: NO_COST,
      result: s.result ?? "green",
      ...(s.gate ? { gate: s.gate } : {}),
      ...(s.cause ? { cause: s.cause } : {}),
      ...(s.detail ? { detail: s.detail } : {}),
    },
  ];
}

export const stepIdOf = (run: string, pass: number, step: string) =>
  `${run}-p${pass}-${step.replace(/\W+/g, "-")}`;

export function startBuild(p: Project, build: string, id = "app/1", title = "A ticket") {
  planAt(p, id, title, [], hoursAgo(9));
  p.append(
    { type: "ticket_moved", id, to: "building", at: hoursAgo(8) },
    { type: "build_started", build, id, pid: process.pid, cap: 5, stamp, at: hoursAgo(8) },
  );
}

export const pass = (build: string, n: number, extra: object) => ({
  type: "pass_recorded",
  build,
  pass: n,
  at: hoursAgo(7 - n),
  ...extra,
});

export async function openPass(page: Page, url: string, id: string, label: string) {
  await page.goto(ticketUrl(url, id));
  const tab = page.locator(`[data-part="pass-tab"][data-pass="${label}"]`);
  await tab.waitFor({ timeout: 20000 });
  await tab.click();
}

export async function boxInfo(page: Page) {
  return page.evaluate(() => {
    const r = (e: Element) => e.getBoundingClientRect();
    return [...document.querySelectorAll('[data-part="box"]')].map((e) => {
      const b = r(e);
      return {
        step: e.getAttribute("data-step") ?? "",
        dashed: e.getAttribute("data-dashed"),
        state: e.getAttribute("data-state"),
        left: b.left,
        right: b.right,
        top: b.top,
        bottom: b.bottom,
        name: e.querySelector('[data-part="box-name"]')?.textContent?.trim() ?? "",
        stateText: e.querySelector('[data-part="box-state"]')?.textContent?.trim() ?? "",
        wall: e.querySelector('[data-part="box-wall"]')?.textContent?.trim() ?? "",
        borderStyle: getComputedStyle(e).borderTopStyle,
      };
    });
  });
}
