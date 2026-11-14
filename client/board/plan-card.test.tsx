// The plan card as the board draws it. See #ui-board-plan.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { SubtreeState } from "../../server/board/subtree-run";
import { PlanCard, planDetail } from "./plan-card";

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

const state = (plan: Partial<SubtreeState["plan"]>, unfinished = 2): SubtreeState => ({
  subtree: "app/sub",
  plan: { subtree: "app/sub", state: "building", tickets: 3, ...plan },
  tickets: 3,
  unfinished,
  run: { state: "none" },
  restart: { builds: [], tickets: [], done: 0 },
});

async function draw(s: SubtreeState, send?: (path: string) => Promise<{ ok: true }>) {
  await act(async () =>
    root.render(
      <ul>
        <PlanCard state={s} send={send} />
      </ul>,
    ),
  );
}
const part = (name: string) => host.querySelector(`[data-part="${name}"]`) as HTMLElement | null;

test("the name links to the subtree on the map and the state is spelled out", async () => {
  await draw(state({ state: "final check" }));
  expect(part("plan-name")?.getAttribute("href")).toBe("/map/app%2Fsub");
  expect(part("plan-state")?.textContent).toBe("final check");
  expect(host.querySelector("[data-plan-card]")?.getAttribute("data-plan-state")).toBe(
    "final check",
  );
  expect(part("pulse")).toBeNull();
});

test("a creating plan pulses and shows its step", async () => {
  await draw(state({ state: "creating", step: "spec writer" }, 0));
  expect(part("pulse")).not.toBeNull();
  expect(part("plan-detail")?.textContent).toBe("spec writer");
});

test("the detail is the step, the reason or the ticket count", () => {
  expect(planDetail({ subtree: "s", state: "creating", tickets: 0 })).toBe("starting");
  expect(planDetail({ subtree: "s", state: "stopped", tickets: 0, reason: "an open card" })).toBe(
    "an open card",
  );
  expect(planDetail({ subtree: "s", state: "stopped", tickets: 0 })).toBe("no reason was recorded");
  expect(planDetail({ subtree: "s", state: "building", tickets: 1 })).toBe("1 ticket");
  expect(planDetail({ subtree: "s", state: "done", tickets: 4 })).toBe("4 tickets");
});

test("Resume and Restart… sit on the card while tickets are unfinished and a send exists", async () => {
  await draw(state({}), async () => ({ ok: true }));
  expect(host.querySelector('[data-action="resume"]')).not.toBeNull();
  expect(host.querySelector('[data-action="restart"]')).not.toBeNull();
  await draw(state({}, 0), async () => ({ ok: true }));
  expect(host.querySelector('[data-action="resume"]')).toBeNull();
});

test("a creating, building or final-check card holds a stop control, and a done or stopped card holds none", async () => {
  for (const plan of ["creating", "building", "final check"] as const) {
    await draw(state({ state: plan }), async () => ({ ok: true }));
    expect(host.querySelector('[data-action="stop"]')).not.toBeNull();
  }
  for (const plan of ["done", "stopped"] as const) {
    await draw(state({ state: plan }), async () => ({ ok: true }));
    expect(host.querySelector('[data-action="stop"]')).toBeNull();
  }
});

test("a press on stop asks first and sends the stop path only after the confirmation", async () => {
  const sent: string[] = [];
  await draw(state({ state: "building" }), async (path: string) => {
    sent.push(path);
    return { ok: true };
  });
  const click = (el: Element | null) => act(async () => (el as HTMLElement).click());
  await click(host.querySelector('[data-action="stop"]'));
  expect(sent).toEqual([]);
  const confirm = document.querySelector('[data-part="stop-confirm"]');
  expect(confirm?.textContent).toContain("Stop app/sub?");
  await click(confirm?.querySelector('[data-answer="stop"]') ?? null);
  expect(sent).toEqual(["/api/subtree-stop/app%2Fsub"]);
});

test("with a handler, the detail line is a button that opens the drawer; without one it is plain text", async () => {
  let opened = 0;
  await act(async () =>
    root.render(
      <ul>
        <PlanCard state={state({})} onOpen={() => opened++} open />
      </ul>,
    ),
  );
  const open = part("plan-open") as HTMLButtonElement;
  expect(open.getAttribute("aria-expanded")).toBe("true");
  await act(async () => open.click());
  expect(opened).toBe(1);
  await draw(state({}));
  expect(part("plan-open")).toBeNull();
  expect(part("plan-detail")?.textContent).toBe("3 tickets");
});
