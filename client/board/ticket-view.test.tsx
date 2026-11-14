import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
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
