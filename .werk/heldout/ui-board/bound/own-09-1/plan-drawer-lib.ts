// Helpers of the held-out tests of ui-board/07: a subtree with a plan, session logs, a spec and ticket files, and the plan drawer.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { Project } from "./lib";
import { file } from "./ticket-lib";

export { assert, browser, check, until, withServer } from "./ticket-lib";
export { file };

const at = "2026-11-09T10:00:00.000Z";
export const stamp = { commit: "abc" };

export const sessionLine = (text: string, when = at) =>
  `${JSON.stringify({ at: when, line: JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text }] } }) })}\n`;

export function sessionFile(p: Project, id: string, ...lines: string[]) {
  mkdirSync(join(p.dir, ".werk", "sessions"), { recursive: true });
  writeFileSync(join(p.dir, ".werk", "sessions", `${id}.jsonl`), lines.join(""));
}
export const sessionPath = (p: Project, id: string) =>
  join(p.dir, ".werk", "sessions", `${id}.jsonl`);

export function pipeline(p: Project, ...events: object[]) {
  mkdirSync(join(p.dir, ".werk"), { recursive: true });
  appendFileSync(
    join(p.dir, ".werk", "pipeline.jsonl"),
    `${events.map((e) => JSON.stringify(e)).join("\n")}\n`,
  );
}
export const stepStarted = (
  run: string,
  stepId: string,
  step: string,
  when = new Date().toISOString(),
) => ({ type: "step_started", run, stepId, step, at: when });
export const stepEnded = (run: string, stepId: string) => ({
  type: "step_ended",
  run,
  stepId,
  at: new Date().toISOString(),
  wallMs: 1000,
  result: "ok",
  cost: { usd: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
});

/** The plan folder of a subtree: spec text and ticket files "NN-x.md". */
export function planFiles(
  p: Project,
  subtree: string,
  spec: string | undefined,
  tickets: [number, string][],
) {
  const folder = join(p.dir, ".werk", "plans", subtree, "tickets");
  mkdirSync(folder, { recursive: true });
  if (spec !== undefined) writeFileSync(join(p.dir, ".werk", "plans", subtree, "spec.md"), spec);
  for (const [n, title] of tickets)
    writeFileSync(join(folder, `${String(n).padStart(2, "0")}-t.md`), file(title));
}

export const planCardOf = (page: Page, subtree: string) =>
  page.locator(`[data-plan-card="${subtree}"]`);
export const drawerOf = (page: Page) => page.locator('[data-part="plan-drawer"]');

/** A finished plan of `app` with both writers' logs, a spec, three tickets and an end of ok. */
export function finishedPlan(p: Project, subtree = "app") {
  sessionFile(
    p,
    "pd-spec",
    sessionLine("spec writer line one"),
    sessionLine("spec writer line two", "2026-11-09T10:00:01.000Z"),
  );
  sessionFile(p, "pd-tix", sessionLine("ticket writer line one", "2026-11-09T10:01:00.000Z"));
  pipeline(
    p,
    stepStarted("plan-pd", "pd-spec", "spec-writer"),
    stepEnded("plan-pd", "pd-spec"),
    stepStarted("plan-pd", "pd-tix", "ticket-writer"),
    stepEnded("plan-pd", "pd-tix"),
  );
  planFiles(p, subtree, "The spec text of the plan.", [
    [1, "First plan ticket"],
    [2, "Second plan ticket"],
    [3, "Third plan ticket"],
  ]);
  p.append(
    { type: "plan_started", plan: "plan-pd", subtree, pid: process.pid, stamp },
    ...[1, 2, 3].map((n) => ({
      type: "ticket_planned",
      id: `${subtree}/${n}`,
      title: `${["First", "Second", "Third"][n - 1]} plan ticket`,
      plan: "plan-pd",
      blocked_by: [],
      cards: {},
    })),
    { type: "plan_ended", plan: "plan-pd", how: "ok", reason: "every check passed" },
  );
}

export async function problems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const root = document.querySelector('[data-part="plan-drawer"]') as HTMLElement;
    const pane = (
      document.querySelector('[data-pane="left"]') as HTMLElement
    ).getBoundingClientRect();
    const out: string[] = [];
    const name = (el: Element) =>
      `<${el.tagName.toLowerCase()} ${el.getAttribute("data-part") ?? el.getAttribute("aria-label") ?? ""}> "${(el.textContent ?? "").trim().slice(0, 30)}"`;
    const rb = root.getBoundingClientRect();
    if (rb.right > pane.right + 1 || rb.left < pane.left - 1)
      out.push(`drawer leaves the pane: ${rb.left}-${rb.right} vs ${pane.left}-${pane.right}`);
    for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
      if (!(el instanceof HTMLElement)) continue;
      const s = getComputedStyle(el);
      if (
        s.display === "none" ||
        s.display === "inline" ||
        s.visibility === "hidden" ||
        el.offsetWidth === 0
      )
        continue;
      const r = el.getBoundingClientRect();
      if (r.right > rb.right + 1 || r.left < rb.left - 1) out.push(`${name(el)} leaves the drawer`);
      if (el.scrollWidth > el.clientWidth + 1) {
        const truncates = s.textOverflow === "ellipsis" && s.whiteSpace === "nowrap";
        if (!truncates && !["auto", "scroll"].includes(s.overflowX))
          out.push(`${name(el)} is wider than its box`);
      }
      if (el.scrollHeight > el.clientHeight + 1 && !["auto", "scroll"].includes(s.overflowY))
        out.push(`${name(el)} is taller than its box`);
    }
    for (const el of Array.from(root.querySelectorAll("button, a[href], [tabindex='0']"))) {
      if (el.getBoundingClientRect().width === 0) continue;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (top && top !== el && !el.contains(top))
        out.push(`${name(el)} is covered by ${name(top)}`);
    }
    return out;
  });
}
