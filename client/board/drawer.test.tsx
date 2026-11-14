import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { TicketDetail } from "../../server/board/ticket-detail";
import type { BoardView, BoardViewTicket } from "../../server/board/view";
import { Board } from "./board";
import { LOG_KEY, SIDEBAR_KEY } from "./drawer";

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

const COLUMNS = ["blocked", "ready", "building", "merging", "done"] as const;
const ticket = (id: string, column: BoardViewTicket["column"], more = {}): BoardViewTicket => ({
  id,
  title: `Title ${id}`,
  column,
  reason: "",
  running: false,
  archived: false,
  retries: 0,
  blockers: 0,
  ...more,
});
const view = (tickets: BoardViewTicket[]): BoardView => ({
  columns: COLUMNS,
  tickets,
  subtrees: [],
});

const detail = (id: string, more: Partial<TicketDetail> = {}): TicketDetail => ({
  id,
  title: `Title ${id}`,
  column: "ready",
  reason: "",
  running: false,
  brief: { what: "Build it.", criteria: [{ text: "It works.", done: false }] },
  cites: [{ id: "card-a", title: "Card A" }],
  blockers: [{ id: "t/0", column: "done" }],
  blocks: [],
  retries: { spent: 2, cap: 5 },
  touches: ["board view"],
  checks: ["make test"],
  status: { failures: [] },
  passes: [],
  ...more,
});

function memory(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  };
}

async function draw(
  props: Partial<Parameters<typeof Board>[0]> & { tickets?: BoardViewTicket[] } = {},
) {
  const { tickets = [ticket("t/1", "ready")], ...rest } = props;
  await act(async () =>
    root.render(
      <Board
        load={async () => view(tickets)}
        tick={0}
        loadTicket={async (id) => detail(id)}
        storage={memory()}
        {...rest}
      />,
    ),
  );
}

const open = async (id: string) =>
  act(async () => {
    (host.querySelector(`[data-ticket="${id}"] button`) as HTMLElement).click();
  });
const part = (name: string) => host.querySelector(`[data-part="${name}"]`) as HTMLElement | null;
const text = (name: string) => part(name)?.textContent ?? "";

test("the drawer of an archived ticket shows who archived it and why", async () => {
  await draw({
    loadTicket: async (id) => detail(id, { archive: { actor: "plan", reason: "not in the spec" } }),
  });
  await open("t/1");
  expect(text("archived-by")).toBe("archived by plan: not in the spec");
});

test("a click on a ticket opens a drawer with its id, its full title and its brief", async () => {
  await draw();
  expect(part("drawer")).toBeNull();
  await open("t/1");
  expect(text("drawer-id")).toBe("t/1");
  expect(text("drawer-title")).toBe("Title t/1");
  expect(text("brief")).toContain("Build it.");
  expect(text("criteria")).toContain("It works.");
  expect(host.querySelector('[data-ticket="t/1"] button')?.getAttribute("aria-pressed")).toBe(
    "true",
  );
  // The columns shrink while the drawer is open.
  expect(host.querySelector('[data-column="ready"] ul')?.className).toContain("overflow-y-auto");
});

test("the sidebar holds the cited cards, the blockers, the retries, the touches and the checks", async () => {
  await draw();
  await open("t/1");
  const link = part("cites")?.querySelector("a") as HTMLAnchorElement;
  expect(link.getAttribute("href")).toBe("/map/card-a");
  expect(link.textContent).toContain("Card A");
  expect(text("blockers")).toContain("t/0");
  expect(text("blockers")).toContain("done");
  expect(text("retries")).toContain("2 of 5");
  expect(text("touches")).toContain("board view");
  expect(text("checks")).toContain("make test");
});

test("a ticket with no build yet shows no Decisions section", async () => {
  await draw();
  await open("t/1");
  expect(part("decisions")).toBeNull();
});

test("a ticket whose builds followed two cards says No new card and names both", async () => {
  await draw({
    loadTicket: async (id) => detail(id, { decisions: { cards: [], followed: ["a", "b"] } }),
  });
  await open("t/1");
  const none = text("no-new-card");
  expect(none).toContain("No new card");
  expect(none).toContain("#a");
  expect(none).toContain("#b");
});

test("each decision card is marked proposal, accepted or gone, and a gone card is no link", async () => {
  await draw({
    loadTicket: async (id) =>
      detail(id, {
        decisions: {
          cards: [
            { id: "c1", title: "One", state: "proposal" },
            { id: "c2", title: "Two", state: "accepted" },
            { id: "c3", title: "Three", state: "gone" },
          ],
          followed: [],
        },
      }),
  });
  await open("t/1");
  const state = (id: string) =>
    host.querySelector(`[data-decision-card="${id}"]`)?.getAttribute("data-state");
  expect(state("c1")).toBe("proposal");
  expect(state("c2")).toBe("accepted");
  expect(state("c3")).toBe("gone");
  expect(host.querySelector('[data-decision-card="c3"] a')).toBeNull();
  expect(host.querySelector('[data-decision-card="c1"] a')).not.toBeNull();
  expect(part("no-new-card")).toBeNull();
});

test("a building ticket shows a log with the full time of each line, and a ready ticket shows none", async () => {
  const log = [
    { at: "2026-11-09T10:00:00.000Z", text: "Bash make test", overseer: false },
    { at: "2026-11-09T10:00:07.000Z", text: "overseer extend", overseer: true },
  ];
  await draw({
    tickets: [ticket("t/1", "building", { running: true }), ticket("t/2", "ready")],
    loadTicket: async (id) =>
      id === "t/1" ? detail(id, { column: "building", running: true, log }) : detail(id),
  });
  await open("t/1");
  const lines = [...host.querySelectorAll('[data-part="log-line"]')];
  expect(lines).toHaveLength(2);
  expect(lines[0]?.textContent).toContain("2026-11-09T10:00:00.000Z");
  expect(lines[1]?.getAttribute("data-overseer")).toBe("true");
  await open("t/2");
  expect(part("drawer-log")).toBeNull();
});

test("a building ticket's drawer reads again on its own and shows the new log lines", async () => {
  let lines = [{ at: "2026-11-09T10:00:00.000Z", text: "first", overseer: false }];
  await draw({
    tickets: [ticket("t/1", "building", { running: true })],
    loadTicket: async (id) => detail(id, { column: "building", log: lines }),
    pollMs: 10,
  });
  await open("t/1");
  expect(host.querySelectorAll('[data-part="log-line"]')).toHaveLength(1);
  lines = [...lines, { at: "2026-11-09T10:00:05.000Z", text: "second", overseer: false }];
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
  expect(host.querySelectorAll('[data-part="log-line"]')).toHaveLength(2);
});

test("a full window of log lines that slides still follows its end", async () => {
  const window = (from: number) =>
    Array.from({ length: 200 }, (_, n) => ({
      at: `2026-11-09T10:00:${String(from + n).padStart(3, "0")}.000Z`,
      text: `line ${from + n}`,
      overseer: false,
    }));
  let lines = window(0);
  await draw({
    tickets: [ticket("t/1", "building", { running: true })],
    loadTicket: async (id) => detail(id, { column: "building", log: lines }),
    pollMs: 10,
  });
  await open("t/1");
  const list = host.querySelector('[data-part="drawer-log"] ol') as HTMLElement;
  Object.defineProperty(list, "scrollHeight", { configurable: true, value: 900 });
  list.scrollTop = 0;
  lines = window(1);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
  expect(host.querySelectorAll('[data-part="log-line"]')).toHaveLength(200);
  expect(list.scrollTop).toBe(900);
});

test("an empty log says that no session line exists yet", async () => {
  await draw({
    tickets: [ticket("t/1", "building")],
    loadTicket: async (id) => detail(id, { column: "building", log: [] }),
  });
  await open("t/1");
  expect(text("log-empty")).toContain("No session line yet");
});

test("the sidebar folds to a rail and the choice is stored; a new page finds it folded", async () => {
  const storage = memory();
  await draw({ storage });
  await open("t/1");
  expect(part("sidebar")).not.toBeNull();
  await act(async () => part("sidebar-fold")?.click());
  expect(part("sidebar")).toBeNull();
  expect(part("rail")).not.toBeNull();
  expect(storage.getItem(SIDEBAR_KEY)).toBe("folded");

  await act(async () => root.unmount());
  root = createRoot(host);
  await draw({ storage });
  await open("t/1");
  expect(part("rail")).not.toBeNull();
  expect(part("sidebar")).toBeNull();
  await act(async () => part("sidebar-unfold")?.click());
  expect(part("sidebar")).not.toBeNull();
  expect(storage.getItem(SIDEBAR_KEY)).toBe("");
});

test("the log can hide the sidebar and double its height, and the choice is stored", async () => {
  const storage = memory();
  await draw({
    tickets: [ticket("t/1", "building")],
    loadTicket: async (id) => detail(id, { column: "building", log: [] }),
    storage,
  });
  await open("t/1");
  const height = () => host.querySelector('[data-part="drawer-log"] ol')?.className ?? "";
  expect(height()).toContain("h-40");
  await act(async () => part("log-wide")?.click());
  expect(height()).toContain("h-80");
  expect(part("sidebar")).toBeNull();
  expect(storage.getItem(LOG_KEY)).toBe("wide");
  await act(async () => part("log-wide")?.click());
  expect(height()).toContain("h-40");
  expect(part("sidebar")).not.toBeNull();
});

test("Archive calls the write for its ticket and closes the drawer when it is taken", async () => {
  const archived: string[] = [];
  await draw({
    archive: async (id) => {
      archived.push(id);
      return { ok: true };
    },
  });
  await open("t/1");
  await act(async () => part("archive")?.click());
  expect(archived).toEqual(["t/1"]);
  expect(part("drawer")).toBeNull();
});

test("a refused Archive keeps the drawer and shows the refusal", async () => {
  await draw({ archive: async () => ({ ok: false, error: "forbidden" }) });
  await open("t/1");
  await act(async () => part("archive")?.click());
  expect(part("drawer")).not.toBeNull();
  expect(text("archive-error")).toContain("forbidden");
});

test("a merging ticket and a page that cannot write show no Archive button", async () => {
  await draw({ tickets: [ticket("t/1", "merging")], archive: async () => ({ ok: true }) });
  await open("t/1");
  expect(part("archive")).toBeNull();
  await act(async () => root.unmount());
  root = createRoot(host);
  await draw();
  await open("t/1");
  expect(part("archive")).toBeNull();
});

test("a failed read shows the failed state, and the drawer reads again on request", async () => {
  let calls = 0;
  await draw({
    loadTicket: async (id) => {
      calls++;
      if (calls === 1) throw new Error("down");
      return detail(id);
    },
  });
  await open("t/1");
  expect(part("drawer-failed")).not.toBeNull();
  await act(async () => part("drawer-failed")?.querySelector("button")?.click());
  expect(part("drawer-failed")).toBeNull();
  expect(text("brief")).toContain("Build it.");
});

test("a ticket whose file is missing says so, and a second click closes the drawer", async () => {
  await draw({ loadTicket: async (id) => detail(id, { brief: undefined }) });
  await open("t/1");
  expect(part("brief-missing")).not.toBeNull();
  await open("t/1");
  expect(part("drawer")).toBeNull();
});

test("a ticket that leaves the board closes its drawer", async () => {
  await draw({ tickets: [ticket("t/1", "ready"), ticket("t/2", "ready")] });
  await open("t/1");
  expect(part("drawer")).not.toBeNull();
  await draw({ tickets: [ticket("t/2", "ready")], tick: 1 });
  expect(part("drawer")).toBeNull();
});

test("the drawer header links to the ticket's full view at its own address", async () => {
  await draw();
  await open("t/1");
  const link = part("drawer")?.querySelector('[data-part="open-full"]') as HTMLAnchorElement;
  expect(link.getAttribute("href")).toBe("/board/t%2F1");
});
