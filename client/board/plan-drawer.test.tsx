// The plan drawer's parts and looks. See #ui-board-plan and #how-ui-states.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PlanDetail } from "../../server/board/plan-detail";
import { PlanDrawer } from "./plan-drawer";

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const line = (text: string) => ({ at: "2026-11-09T10:00:00.000Z", text, overseer: false });
const detail = (over: Partial<PlanDetail> = {}): PlanDetail => ({
  subtree: "s",
  plan: "plan-s",
  state: "done",
  spec: "The spec text.",
  tickets: [
    { id: "s/1", number: 1, title: "First", column: "done", archived: false },
    { number: 2, title: "No board ticket", archived: false },
  ],
  end: { how: "ok", reason: "all good" },
  specWriter: { state: "ended", result: "ok", lines: [line("spec line")] },
  ticketWriter: { state: "ended", result: "ok", lines: [line("ticket line")] },
  finalCheck: { state: "not-started" },
  ...over,
});

const part = (name: string) => host.querySelector(`[data-part="${name}"]`) as HTMLElement | null;
const log = (name: string) => host.querySelector(`[data-log="${name}"]`) as HTMLElement | null;

async function draw(load: () => Promise<PlanDetail>, tick = 0, pollMs?: number) {
  await act(async () =>
    root.render(
      <PlanDrawer subtree="s" load={load} tick={tick} onClose={() => {}} pollMs={pollMs} />,
    ),
  );
}

test("it shows both writers' lines, the spec, linked tickets and the end", async () => {
  await draw(async () => detail());
  expect(log("spec-writer")?.textContent).toContain("spec line");
  expect(log("ticket-writer")?.textContent).toContain("ticket line");
  expect(part("spec-text")?.textContent).toBe("The spec text.");
  expect(host.querySelector('[data-plan-ticket="s/1"] a')?.getAttribute("href")).toBe(
    "/board/s%2F1",
  );
  expect(host.querySelector('[data-plan-ticket=""] a')).toBeNull();
  expect(part("plan-end-how")?.textContent).toBe("ok");
  expect(part("plan-end-reason")?.textContent).toBe("all good");
});

test("a writer that has not started shows its empty look, and a log that failed shows its failed look", async () => {
  await draw(async () =>
    detail({
      state: "creating",
      end: undefined,
      spec: undefined,
      tickets: [],
      ticketWriter: { state: "not-started" },
      specWriter: { state: "failed" },
    }),
  );
  expect(log("ticket-writer")?.textContent).toContain("The ticket writer has not started yet.");
  expect(log("spec-writer")?.querySelector('[data-part="log-failed"]')).not.toBeNull();
  expect(part("spec-missing")).not.toBeNull();
  expect(part("tickets-empty")).not.toBeNull();
  expect(part("plan-end-none")?.textContent).toBe("The plan is still running.");
});

test("a failed first read shows the failed look, and Read again reads", async () => {
  let calls = 0;
  await draw(async () => {
    calls++;
    if (calls === 1) throw new Error("no");
    return detail();
  });
  expect(part("plan-drawer-failed")).not.toBeNull();
  await act(async () => {
    host.querySelector<HTMLButtonElement>("[data-part=plan-drawer-failed] button")?.click();
  });
  expect(part("plan-drawer-failed")).toBeNull();
  expect(part("spec-text")).not.toBeNull();
});

test("a drawer in its final check reads again by itself, so the log grows without a reload", async () => {
  let calls = 0;
  await draw(
    async () => {
      calls++;
      return detail({
        state: "final check",
        finalCheck: {
          state: "running",
          lines: Array.from({ length: calls }, (_, n) => line(`l${n}`)),
        },
      });
    },
    0,
    10,
  );
  await act(async () => {
    await new Promise((r) => setTimeout(r, 60));
  });
  expect(log("final-check")?.querySelectorAll('[data-part="log-line"]').length).toBeGreaterThan(1);
});

test("a read that has not answered shows the loading look", async () => {
  await draw(() => new Promise(() => {}));
  expect(part("plan-drawer-loading")).not.toBeNull();
});
