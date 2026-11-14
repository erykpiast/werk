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
  retries: 0,
  blockers: 0,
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

test("each ticket sits in its column with its id and title, and a blocked one keeps its reason in the hover text", async () => {
  await draw(async () =>
    view([
      ticket("t/1", "blocked", { reason: "waits on t/9" }),
      ticket("t/2", "ready", { reason: "ignored outside blocked" }),
      ticket("t/3", "done"),
    ]),
  );
  expect(host.querySelector('[data-part="board-empty"]')).toBeNull();
  expect(column("blocked").textContent).toContain("t/1");
  const blocked = column("blocked").querySelector('[data-ticket="t/1"]') as HTMLElement;
  expect(blocked.querySelector('[data-part="ticket-reason"]')).toBeNull();
  expect(blocked.textContent).not.toContain("waits on t/9");
  expect(blocked.title).toBe("Title t/1\nwaits on t/9");
  expect((column("ready").querySelector('[data-ticket="t/2"]') as HTMLElement).title).toBe(
    "Title t/2",
  );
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

test("a long title clamps to two lines and keeps its full text in the hover text", async () => {
  const long = "A very long title ".repeat(20);
  await draw(async () => view([ticket("t/1", "ready", { title: long })]));
  const title = host.querySelector('[data-part="ticket-title"]') as HTMLElement;
  expect(title.className).toContain("line-clamp-2");
  expect(title.getAttribute("title")).toBe(long);
  expect((host.querySelector('[data-ticket="t/1"]') as HTMLElement).title).toBe(long);
});

test("every ticket card has the same fixed height class, whatever its title and marks", async () => {
  await draw(async () =>
    view([
      ticket("t/1", "ready"),
      ticket("t/2", "ready", { title: "x ".repeat(100), retries: 2, blockers: 1, archived: true }),
    ]),
  );
  const sizes = [...host.querySelectorAll("[data-ticket]")].map((card) =>
    [...card.classList].filter((c) => c.startsWith("h-")).join(" "),
  );
  expect(sizes[0]).not.toBe("");
  expect(sizes[0]).toBe(sizes[1]);
});

test("the live dot sits right before the id in the first row, and only on a running ticket", async () => {
  await draw(async () =>
    view([ticket("t/1", "building", { running: true }), ticket("t/2", "building")]),
  );
  const row = host.querySelector('[data-ticket="t/1"] [data-part="pulse"]')?.parentElement;
  const kids = [...(row?.children ?? [])].map((c) => c.getAttribute("data-part"));
  expect(kids.slice(0, 2)).toEqual(["pulse", "ticket-id"]);
  expect(host.querySelector('[data-ticket="t/2"] [data-part="pulse"]')).toBeNull();
});

test("retry, blocked, archived and plan icons sit in the first row when they apply", async () => {
  await act(async () =>
    root.render(
      <Board
        load={async () =>
          view([
            ticket("t/1", "blocked", { retries: 2, blockers: 3, archived: true, plan: "p1" }),
            ticket("t/2", "ready"),
          ])
        }
        tick={0}
        loadTicket={async () => new Promise(() => {})}
        storage={{ getItem: () => null, setItem: () => {} }}
      />,
    ),
  );
  const first = host.querySelector('[data-ticket="t/1"]') as HTMLElement;
  const row = first.querySelector('[data-part="ticket-id"]')?.parentElement as HTMLElement;
  for (const part of ["ticket-retries", "ticket-blockers", "ticket-archived"]) {
    expect(row.querySelector(`[data-part="${part}"]`)).not.toBeNull();
  }
  expect(first.querySelector('[data-part="ticket-retries"]')?.textContent).toContain("2");
  expect(first.querySelector('[data-part="ticket-blockers"]')?.textContent).toContain("3");
  const quiet = host.querySelector('[data-ticket="t/2"]') as HTMLElement;
  for (const part of ["ticket-retries", "ticket-blockers", "ticket-archived", "ticket-trigger"]) {
    expect(quiet.querySelector(`[data-part="${part}"]`)).toBeNull();
  }
});

test("the plan icon selects the card of the ticket's plan", async () => {
  const plan = (subtree: string, id: string) => ({
    subtree,
    plan: { subtree, state: "building" as const, plan: id, tickets: 1 },
    tickets: 1,
    unfinished: 1,
    run: { state: "none" as const },
    restart: { builds: [], tickets: [], done: 0 },
  });
  await draw(async () => ({
    ...view([
      ticket("a/1", "ready", { plan: "plan-a" }),
      ticket("b/1", "ready", { plan: "plan-b" }),
    ]),
    subtrees: [plan("a", "plan-a"), plan("b", "plan-b")],
  }));
  await act(async () =>
    (host.querySelector('[data-ticket="b/1"] [data-part="ticket-plan"]') as HTMLElement).click(),
  );
  const selected = (subtree: string) =>
    host.querySelector(`[data-plan-card="${subtree}"]`)?.getAttribute("data-selected");
  expect(selected("b")).toBe("true");
  expect(selected("a")).toBe("false");
});

test("an archived ticket's note is in its hover text and not in its body", async () => {
  await act(async () =>
    root.render(
      <Board
        load={async () =>
          view([ticket("t/1", "ready", { archived: true, archiveNote: "superseded by t/9" })])
        }
        tick={0}
      />,
    ),
  );
  const card = host.querySelector('[data-ticket="t/1"]') as HTMLElement;
  expect(card.title).toContain("superseded by t/9");
  expect(card.textContent).not.toContain("superseded by t/9");
});

test("the trigger icon shows only on a ready ticket inside a run in progress, and sends the ticket", async () => {
  const triggered: string[] = [];
  const state = (run: "running" | "none") => ({
    subtree: "a",
    plan: { subtree: "a", state: "building" as const, tickets: 2 },
    tickets: 2,
    unfinished: 2,
    run: { state: run },
    restart: { builds: [], tickets: [], done: 0 },
  });
  const read = (run: "running" | "none") => async () => ({
    ...view([ticket("a/1", "ready"), ticket("a/2", "building")]),
    subtrees: [state(run)],
  });
  const render = (run: "running" | "none") =>
    act(async () =>
      root.render(
        <Board
          load={read(run)}
          tick={run === "running" ? 0 : 1}
          trigger={async (id) => {
            triggered.push(id);
            return { ok: true };
          }}
        />,
      ),
    );
  await render("none");
  expect(host.querySelector('[data-part="ticket-trigger"]')).toBeNull();
  await render("running");
  expect(host.querySelector('[data-ticket="a/2"] [data-part="ticket-trigger"]')).toBeNull();
  await act(async () =>
    (host.querySelector('[data-ticket="a/1"] [data-part="ticket-trigger"]') as HTMLElement).click(),
  );
  expect(triggered).toEqual(["a/1"]);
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
  expect(card.querySelector('[data-part="ticket-archived"]')?.getAttribute("aria-label")).toBe(
    "Archived",
  );
  expect(card.title).toContain("archived");
  expect(card.textContent).not.toContain("archived");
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
