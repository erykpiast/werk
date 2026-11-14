import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PassTab } from "../../server/board/pass-tabs";
import type { TicketDetail } from "../../server/board/ticket-detail";
import { TicketMissing } from "./ticket-missing";
import { TicketView } from "./ticket-view";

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

const detail = (more: Partial<TicketDetail> = {}): TicketDetail => ({
  id: "t/3",
  title: "Full title of t/3",
  column: "blocked",
  reason: "waits on t/1",
  running: false,
  brief: { what: "Build it.", criteria: [{ text: "It works.", done: false }] },
  cites: [{ id: "card-a", title: "Card A" }],
  blockers: [
    { id: "t/1", column: "building" },
    { id: "t/2", column: "ready" },
  ],
  blocks: [],
  retries: { spent: 0 },
  touches: ["board view"],
  checks: ["make test"],
  status: { failures: [] },
  passes: [],
  ...more,
});

const part = (name: string) => host.querySelector(`[data-part="${name}"]`) as HTMLElement | null;

async function draw(load: (id: string) => Promise<TicketDetail>, more = {}) {
  await act(async () => root.render(<TicketView id="t/3" load={load} tick={0} {...more} />));
}

test("the view shows the id, the title, the state chip and the rail with the brief", async () => {
  await draw(async () => detail());
  expect(part("ticket-id")?.textContent).toBe("t/3");
  expect(part("ticket-title")?.textContent).toBe("Full title of t/3");
  expect(part("state-chip")?.textContent).toBe("blocked");
  expect(part("brief")?.textContent).toContain("Build it.");
  expect(part("criteria")?.textContent).toContain("It works.");
  expect(part("checks")?.textContent).toContain("make test");
  expect(part("touches")?.textContent).toContain("board view");
  expect(part("ticket-close")?.getAttribute("href")).toBe("/board");
  expect(host.querySelector('[data-card-link="card-a"]')?.getAttribute("href")).toBe("/map/card-a");
});

test("two blockers draw as chips with their states on the left, and an empty right side says none", async () => {
  await draw(async () => detail());
  const chips = [...host.querySelectorAll('[data-part="blocked-by"] [data-ticket-chip]')];
  expect(chips.map((chip) => chip.textContent)).toEqual(["t/1building", "t/2ready"]);
  expect(chips[0]?.getAttribute("href")).toBe("/board/t%2F1");
  expect(part("blocks")?.textContent).toBe("none");
});

test("a ticket with no blocker shows none on the left, and the tickets it blocks draw on the right", async () => {
  await draw(async () => detail({ blockers: [], blocks: [{ id: "t/4", column: "blocked" }] }));
  expect(part("blocked-by")?.textContent).toBe("none");
  expect(part("blocks")?.querySelector('[data-ticket-chip="t/4"]')?.textContent).toContain(
    "blocked",
  );
});

test("a ticket that the board does not hold shows the not-found page", async () => {
  await draw(async () => {
    throw new TicketMissing("no");
  });
  expect(host.querySelector('[data-view="ticket-notfound"]')?.textContent).toContain("t/3");
});

test("a failed read shows the failed state, and the loading state shows before the read lands", async () => {
  await draw(async () => {
    throw new Error("down");
  });
  expect(part("ticket-failed")).not.toBeNull();
  await act(async () =>
    root.render(<TicketView key="again" id="t/3" load={() => new Promise(() => {})} tick={0} />),
  );
  expect(host.querySelector('[data-view="ticket-loading"]')).not.toBeNull();
});

test("Archive archives the ticket and then calls onArchived", async () => {
  let archived = "";
  let done = false;
  await draw(async () => detail(), {
    archive: async (id: string) => {
      archived = id;
      return { ok: true };
    },
    onArchived: () => {
      done = true;
    },
  });
  await act(async () => part("archive")?.click());
  expect(archived).toBe("t/3");
  expect(done).toBe(true);
});

test("the wide pane opens with a status line in the role of the state, and the chip shows the time", async () => {
  const since = new Date(Date.now() - 3 * 3_600_000).toISOString();
  await draw(async () => detail({ status: { since, failures: [] } }));
  const line = part("status-line");
  expect(line?.getAttribute("data-role")).toBe("blocked");
  expect(part("status-first")?.textContent).toBe("Blocked: waits on t/1 (building), t/2 (ready)");
  expect(part("status-second")?.textContent).toContain("3 h");
  expect(part("state-chip")?.textContent).toBe("blocked · 3 h");
});

test("a capped ticket shows a red line with the label, the gate and the card", async () => {
  await draw(async () =>
    detail({
      column: "ready",
      status: {
        build: { number: 1, ended: "capped" },
        failures: [
          { label: "1 - 2", gate: { kind: "grader", card: "ui-filter-order" }, class: "judge" },
        ],
      },
    }),
  );
  expect(part("status-line")?.getAttribute("data-role")).toBe("failed");
  expect(part("status-first")?.textContent).toBe("Failed at 1 - 2: grader gap on #ui-filter-order");
});

const tab = (build: number, pass: number, state: PassTab["state"]): PassTab => ({
  run: `b${build}`,
  build,
  pass,
  label: `${build} - ${pass}`,
  state,
  steps: [],
});
const row = () => [...host.querySelectorAll('[data-part="pass-tab"]')] as HTMLElement[];

test("the tabs show build and pass numbers in order, coloured by state, with a gap between builds", async () => {
  await draw(async () =>
    detail({ passes: [tab(1, 1, "failed"), tab(1, 2, "passed"), tab(2, 1, "running")] }),
  );
  expect(row().map((t) => t.textContent)).toEqual(["1 - 1", "1 - 2", "2 - 1"]);
  expect(row().map((t) => t.getAttribute("data-state"))).toEqual(["failed", "passed", "running"]);
  expect(row()[0]?.className).toContain("line-failed");
  expect(row()[2]?.className).toContain("line-building");
  expect(row()[2]?.className).toContain("ml-3");
  expect(row()[1]?.className).not.toContain("ml-3");
  for (const t of row()) expect(t.textContent).toMatch(/^[\d -]+$/);
});

test("the running pass is selected on open, otherwise the last tab", async () => {
  await draw(async () => detail({ passes: [tab(1, 1, "failed"), tab(2, 1, "running")] }));
  expect(row().map((t) => t.getAttribute("aria-selected"))).toEqual(["false", "true"]);
  await act(async () => root.render(<div />));
  await draw(async () => detail({ passes: [tab(1, 1, "failed"), tab(2, 1, "passed")] }));
  expect(row().map((t) => t.getAttribute("aria-selected"))).toEqual(["false", "true"]);
});

test("a live refresh keeps the tab the person selected", async () => {
  let passes = [tab(1, 1, "failed"), tab(1, 2, "running")];
  const load = async () => detail({ passes });
  await draw(load);
  await act(async () => row()[0]?.click());
  expect(row()[0]?.getAttribute("aria-selected")).toBe("true");
  passes = [tab(1, 1, "failed"), tab(1, 2, "failed"), tab(1, 3, "running")];
  await act(async () => root.render(<TicketView id="t/3" load={load} tick={1} />));
  expect(row().map((t) => t.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
});

test("a ticket that no build started shows the empty look in place of the row", async () => {
  await draw(async () => detail());
  expect(part("passes-empty")).not.toBeNull();
  expect(part("pass-tabs")).toBeNull();
});

test("a building ticket shows its live log above the tabs, and a ticket that is not building shows none", async () => {
  await draw(async () =>
    detail({
      column: "building",
      passes: [tab(1, 1, "running")],
      log: [{ at: "2026-11-09T10:00:00.000Z", text: "Edit a.ts", overseer: false }],
    }),
  );
  const log = part("live-log");
  expect(log?.textContent).toContain("Edit a.ts");
  const tabs = part("pass-tabs");
  expect(
    (log?.compareDocumentPosition(tabs as Node) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  await act(async () => root.render(<div />));
  await draw(async () => detail({ passes: [tab(1, 1, "passed")] }));
  expect(part("live-log")).toBeNull();
});
