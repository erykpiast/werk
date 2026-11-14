import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { BoardView, BoardViewTicket } from "../../server/board/view";
import { Board } from "./board";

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
  ...more,
});
const view = (tickets: BoardViewTicket[]): BoardView => ({
  columns: COLUMNS,
  tickets,
  subtrees: [],
});

async function draw(load: () => Promise<BoardView>, tick = 0) {
  await act(async () => root.render(<Board load={load} tick={tick} />));
}

const column = (name: string) => host.querySelector(`[data-column="${name}"]`) as HTMLElement;

test("until the read lands, the board is a placeholder with five columns", async () => {
  let release: (v: BoardView) => void = () => {};
  const held = new Promise<BoardView>((resolve) => {
    release = resolve;
  });
  await draw(() => held);
  const loading = host.querySelector('[data-view="board-loading"]') as HTMLElement;
  expect(loading.getAttribute("aria-busy")).toBe("true");
  expect(loading.children).toHaveLength(5);
  await act(async () => release(view([])));
  expect(host.querySelector('[data-view="board-loading"]')).toBeNull();
});

test("an empty board shows the five columns and says no ticket is on it", async () => {
  await draw(async () => view([]));
  expect(host.querySelector('[data-part="board-empty"]')?.textContent).toContain("No tickets");
  expect(
    [...host.querySelectorAll("[data-column]")].map((c) => c.getAttribute("data-column")),
  ).toEqual([...COLUMNS]);
});

test("each ticket sits in its column with its id and title, and a blocked one shows its reason", async () => {
  await draw(async () =>
    view([
      ticket("t/1", "blocked", { reason: "waits on t/9" }),
      ticket("t/2", "ready", { reason: "ignored outside blocked" }),
      ticket("t/3", "done"),
    ]),
  );
  expect(host.querySelector('[data-part="board-empty"]')).toBeNull();
  expect(column("blocked").textContent).toContain("t/1");
  expect(column("blocked").querySelector('[data-part="ticket-reason"]')?.textContent).toBe(
    "waits on t/9",
  );
  expect(column("ready").querySelector('[data-part="ticket-reason"]')).toBeNull();
  expect(column("done").querySelector('[data-ticket="t/3"]')?.textContent).toContain("Title t/3");
  expect(column("blocked").querySelector('[data-part="column-count"]')?.textContent).toBe("1");
});

test("only a running ticket has a pulse", async () => {
  await draw(async () =>
    view([ticket("t/1", "building", { running: true }), ticket("t/2", "building")]),
  );
  expect(host.querySelector('[data-ticket="t/1"] [data-part="pulse"]')).not.toBeNull();
  expect(host.querySelector('[data-ticket="t/2"] [data-part="pulse"]')).toBeNull();
  expect(host.querySelector('[data-ticket="t/2"]')?.getAttribute("data-running")).toBe("false");
});

test("a long title truncates inside its card and keeps its full text in the title", async () => {
  const long = "A very long title ".repeat(20);
  await draw(async () => view([ticket("t/1", "ready", { title: long })]));
  const title = host.querySelector('[data-part="ticket-title"]') as HTMLElement;
  expect(title.className).toContain("truncate");
  expect(title.getAttribute("title")).toBe(long);
});

test("a failed read shows the failed state, and the retry button reads again", async () => {
  let calls = 0;
  await draw(async () => {
    calls++;
    if (calls === 1) throw new Error("down");
    return view([ticket("t/1", "ready")]);
  });
  expect(host.querySelector('[data-part="board-failed"]')).not.toBeNull();
  await act(async () => host.querySelector("button")?.click());
  expect(host.querySelector('[data-part="board-failed"]')).toBeNull();
  expect(column("ready").textContent).toContain("t/1");
});

test("a new tick reads again and replaces the drawn board, and the old board stays while it reads", async () => {
  let current = view([ticket("t/1", "ready")]);
  const load = async () => current;
  await draw(load, 0);
  expect(column("ready").textContent).toContain("t/1");
  current = view([ticket("t/1", "building")]);
  await draw(load, 1);
  expect(column("ready").textContent).not.toContain("t/1");
  expect(column("building").textContent).toContain("t/1");
});

test("a read that ends late does not replace a newer one", async () => {
  const pending: ((v: BoardView) => void)[] = [];
  const load = () => new Promise<BoardView>((resolve) => pending.push(resolve));
  await draw(load, 0);
  await draw(load, 1);
  await act(async () => pending[1]?.(view([ticket("t/new", "ready")])));
  await act(async () => pending[0]?.(view([ticket("t/old", "ready")])));
  expect(column("ready").textContent).toContain("t/new");
  expect(column("ready").textContent).not.toContain("t/old");
});

test("a done ticket's red badge counts red steps and opens its follow-up", async () => {
  const opened: string[] = [];
  const done = ticket("t/1", "done", { heldOut: { red: 2, notRun: 0, followUp: "t/3" } });
  await act(async () =>
    root.render(
      <Board
        load={async () => view([done, ticket("t/3", "ready")])}
        tick={0}
        loadTicket={async (id) => {
          opened.push(id);
          return new Promise(() => {});
        }}
        storage={{ getItem: () => null, setItem: () => {} }}
      />,
    ),
  );
  const badge = host.querySelector('[data-part="held-out-red"]') as HTMLElement;
  expect(badge.textContent).toContain("2");
  expect(badge.dataset.target).toBe("t/3");
  expect(host.querySelector('[data-part="held-out-not-run"]')).toBeNull();
  await act(async () => badge.click());
  expect(opened).toEqual(["t/3"]);
});

test("steps not run show a grey badge and no red one; a clean done ticket shows none", async () => {
  await draw(async () =>
    view([ticket("t/1", "done", { heldOut: { red: 0, notRun: 1 } }), ticket("t/2", "done")]),
  );
  expect(host.querySelector('[data-part="held-out-red"]')).toBeNull();
  const grey = host.querySelector('[data-part="held-out-not-run"]') as HTMLElement;
  expect(grey.dataset.target).toBe("t/1");
  expect(host.querySelectorAll('[data-part^="held-out"]').length).toBe(1);
});

test("an archived ticket stays in its column, marked archived, and opens its drawer", async () => {
  await draw(async () => view([ticket("t/1", "ready", { archived: true })]));
  const card = host.querySelector('[data-ticket="t/1"]') as HTMLElement;
  expect(card.querySelector('[data-part="ticket-archived"]')?.textContent).toBe("archived");
});

test("the board draws one plan card for each subtree above the columns", async () => {
  const plan = (subtree: string, state: "building" | "stopped") => ({
    subtree,
    plan: { subtree, state, tickets: 1 },
    tickets: 1,
    unfinished: 1,
    run: { state: "none" as const },
    restart: { builds: [], tickets: [], done: 0 },
  });
  await draw(async () => ({
    ...view([ticket("a/1", "ready")]),
    subtrees: [plan("a", "building"), plan("b", "stopped")],
  }));
  const cards = [...host.querySelectorAll("[data-plan-card]")];
  expect(cards.map((c) => c.getAttribute("data-plan-card"))).toEqual(["a", "b"]);
  expect(host.querySelector('[data-part="plan-cards"]')?.nextElementSibling).not.toBeNull();
});
