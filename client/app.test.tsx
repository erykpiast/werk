import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { App, type AppProps } from "./app";
import { draftKey } from "./draft";
import type { HeaderIndex } from "./header-index";
import type { LiveHandlers } from "./live";
import { HOME, type Place, pathOf, storageKey } from "./place";
import type { Read } from "./view-reader";

type Pending = { place: Place; resolve: (read: Read) => void };

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  window.history.replaceState(null, "", "/map");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  window.localStorage.clear();
});

const EMPTY: HeaderIndex = { nodes: [], counts: {} };
const ok = (html: string): Read => ({ status: "ok", html });
const link = (id: string, text = id) => `<a href="/map/${id}">${text}</a>`;

/** Renders the app with a server that answers each read when the test says so. */
async function mount(initial: Place = HOME, restored = false, overrides: Partial<AppProps> = {}) {
  const pending: Pending[] = [];
  const handlers: { current?: LiveHandlers } = {};
  let closed = 0;
  const props: AppProps = {
    project: "shop",
    initial: { place: initial, restored },
    load: (place) => new Promise<Read>((resolve) => pending.push({ place, resolve })),
    connect: (h) => {
      handlers.current = h;
      return () => {
        closed++;
      };
    },
    loadIndex: async () => EMPTY,
    storage: window.localStorage,
    onReload: () => {},
    send: async () => ({ ok: true }),
    ...overrides,
  };
  await act(async () => root.render(<App {...props} />));
  const view = () => host.querySelector('[data-slot="view"]') as HTMLElement;
  const answer = async (index: number, read: Read) => {
    await act(async () => (pending[index] as Pending).resolve(read));
  };
  return { pending, handlers, view, answer, closed: () => closed };
}

/** Sets the value of a React textarea the way a keystroke does. */
function typeInto(box: HTMLTextAreaElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
  set?.call(box, value);
  box.dispatchEvent(new window.Event("input", { bubbles: true }));
}

const click = (el: Element, init: MouseEventInit = {}) =>
  act(async () => {
    el.dispatchEvent(
      new window.MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init }),
    );
  });

test("the layout is two panes: a header with two rows over the view slot, and the chat pane in the right slot", async () => {
  const app = await mount();
  expect(host.querySelector('[data-pane="left"] header [data-row="scope"]')).not.toBeNull();
  expect(host.querySelector('[data-pane="left"] header [data-row="controls"]')).not.toBeNull();
  expect(app.view()).not.toBeNull();
  expect(
    host.querySelector('[data-pane="right"][data-slot="chat"] [data-island="chat"]'),
  ).not.toBeNull();
});

test("the view shows what the read returns, and a placeholder in the shape of the card page before it lands", async () => {
  const app = await mount();
  expect(app.view().querySelector('[data-view="loading"]')).not.toBeNull();
  expect(app.view().querySelector('[data-part="skeleton-hero"]')).not.toBeNull();
  await app.answer(0, ok("<p>home</p>"));
  expect(app.view().innerHTML).toBe("<p>home</p>");
});

test("a move to another place draws the placeholder until its read lands, and a signal read keeps the view", async () => {
  const app = await mount();
  await app.answer(0, ok(link("a")));
  await act(async () => app.handlers.current?.onChange());
  expect(app.view().querySelector('[data-view="loading"]')).toBeNull();
  await click(app.view().querySelector("a") as Element);
  expect(app.view().querySelector('[data-view="loading"]')).not.toBeNull();
  await app.answer(2, ok("<h1>A</h1>"));
  expect(app.view().innerHTML).toBe("<h1>A</h1>");
});

test("the failed state shows while the live channel is broken, and goes at the next connect", async () => {
  const app = await mount();
  await app.answer(0, ok("<p>home</p>"));
  expect(host.querySelector('[data-part="offline"]')).toBeNull();
  await act(async () => app.handlers.current?.onDisconnect?.());
  expect(host.querySelector('[data-part="offline"]')?.textContent).toContain(
    "reconnects on its own",
  );
  expect(app.view().innerHTML).toBe("<p>home</p>");
  await act(async () => app.handlers.current?.onConnect());
  expect(host.querySelector('[data-part="offline"]')).toBeNull();
  expect(app.pending.at(-1)?.place).toEqual(HOME);
});

test("a click on a card link changes the address with no page load and reads that card", async () => {
  const app = await mount();
  await app.answer(0, ok(link("how", "How")));
  const before = window.history.length;
  await click(app.view().querySelector("a") as Element);
  expect(window.location.pathname).toBe(pathOf({ kind: "card", id: "how" }));
  expect(window.history.length).toBe(before + 1);
  expect(app.pending.at(-1)?.place).toEqual({ kind: "card", id: "how" });
  await app.answer(1, ok("<h1>How</h1>"));
  expect(app.view().innerHTML).toBe("<h1>How</h1>");
  expect(host.querySelector('[data-part="scope-card"]')?.textContent).toContain("how");
});

test("Back reads the home again", async () => {
  const app = await mount();
  await app.answer(0, ok(link("how")));
  await click(app.view().querySelector("a") as Element);
  await app.answer(1, ok("<h1>How</h1>"));
  await act(async () => {
    window.history.back();
    await Bun.sleep(20);
  });
  expect(window.location.pathname).toBe("/map");
  expect(app.pending.at(-1)?.place).toEqual(HOME);
});

test("a click with a modifier key is left to the browser", async () => {
  const app = await mount();
  await app.answer(0, ok(link("how")));
  const reads = app.pending.length;
  const anchor = app.view().querySelector("a") as Element;
  let prevented = true;
  anchor.addEventListener("click", (event) => {
    prevented = event.defaultPrevented;
  });
  await click(anchor, { ctrlKey: true });
  expect(prevented).toBe(false);
  expect(app.pending.length).toBe(reads);
});

test("a link outside the map views is left to the browser", async () => {
  const app = await mount();
  await app.answer(0, ok('<a href="/elsewhere">x</a><a href="https://example.com/map/a">y</a>'));
  const reads = app.pending.length;
  for (const a of app.view().querySelectorAll("a")) await click(a);
  expect(app.pending.length).toBe(reads);
});

test("a map-changed signal makes the view read the open card again", async () => {
  const app = await mount({ kind: "card", id: "how" });
  await app.answer(0, ok("<h1>old</h1>"));
  expect(app.pending.length).toBe(1);
  await act(async () => app.handlers.current?.onChange());
  expect(app.pending.length).toBe(2);
  expect(app.pending[1]?.place).toEqual({ kind: "card", id: "how" });
  await app.answer(1, ok("<h1>new</h1>"));
  expect(app.view().innerHTML).toBe("<h1>new</h1>");
});

test("each connect of the live channel reads the open view again", async () => {
  const app = await mount();
  await act(async () => app.handlers.current?.onConnect());
  expect(app.pending.length).toBe(2);
});

test("a late read of an earlier card does not land", async () => {
  const app = await mount();
  await app.answer(0, ok(link("a") + link("b")));
  await click(app.view().querySelector("a") as Element);
  // Back and Forward move to the second card while the read of the first still runs.
  await act(async () => {
    window.history.pushState(null, "", pathOf({ kind: "card", id: "b" }));
    window.dispatchEvent(new window.PopStateEvent("popstate"));
  });
  expect(app.pending.length).toBe(3);
  await app.answer(2, ok("<h1>B</h1>"));
  await app.answer(1, ok("<h1>A</h1>"));
  expect(app.view().innerHTML).toBe("<h1>B</h1>");
});

test("a card that opened is stored, the home is not, and a missing card is not", async () => {
  const key = storageKey("shop");
  const home = await mount();
  await home.answer(0, ok("<p>home</p>"));
  expect(window.localStorage.getItem(key)).toBeNull();
  act(() => root.unmount());

  root = createRoot(host);
  const open = await mount({ kind: "card", id: "how" });
  await open.answer(0, ok("<h1>How</h1>"));
  expect(window.localStorage.getItem(key)).toBe("how");

  await act(async () => open.handlers.current?.onChange());
  await open.answer(1, { status: "missing", html: "<h1>Card not found</h1>" });
  expect(window.localStorage.getItem(key)).toBeNull();
  expect(open.view().innerHTML).toContain("Card not found");
});

test("a restored card that the map no longer holds sends the person to the home", async () => {
  window.localStorage.setItem(storageKey("shop"), "gone");
  window.history.replaceState(null, "", "/map/gone");
  const app = await mount({ kind: "card", id: "gone" }, true);
  await app.answer(0, { status: "missing", html: "<h1>Card not found</h1>" });
  expect(window.location.pathname).toBe("/map");
  expect(window.localStorage.getItem(storageKey("shop"))).toBeNull();
  expect(app.pending.at(-1)?.place).toEqual(HOME);
  await app.answer(app.pending.length - 1, ok("<p>home</p>"));
  expect(app.view().innerHTML).toBe("<p>home</p>");
});

test("a reload signal reaches the page, and unmount closes the live channel", async () => {
  let reloads = 0;
  const app = await mount(HOME, false, { onReload: () => reloads++ });
  await act(async () => app.handlers.current?.onReload());
  expect(reloads).toBe(1);
  act(() => root.unmount());
  expect(app.closed()).toBe(1);
  root = createRoot(host);
});

test("a reload signal stashes the composer draft in the tab's session storage first", async () => {
  window.sessionStorage.clear();
  let stashed: string | null = null;
  const app = await mount(HOME, false, {
    onReload: () => {
      stashed = window.sessionStorage.getItem(draftKey("shop"));
    },
  });
  const box = host.querySelector('[data-part="composer"]') as HTMLTextAreaElement;
  await act(async () => typeInto(box, "half a thought"));
  await act(async () => app.handlers.current?.onReload());
  expect(stashed as string | null).toBe("half a thought");
  window.sessionStorage.clear();
});

const idx = (parent?: string, id = "c"): HeaderIndex => ({
  nodes: [
    {
      id: "what",
      kind: "card",
      title: "What",
      why: "",
      finding: "",
      status: "decided",
      stale: false,
      postponed: false,
    },
    {
      id: "a",
      kind: "card",
      title: "Alpha",
      why: "",
      finding: "",
      status: "decided",
      stale: false,
      postponed: false,
      parent: "what",
    },
    {
      id: "b",
      kind: "card",
      title: "Beta",
      why: "",
      finding: "",
      status: "open",
      stale: false,
      postponed: false,
      parent: "a",
    },
    {
      id,
      kind: "card",
      title: "Gamma",
      why: "retry words",
      finding: "",
      status: "open",
      stale: false,
      postponed: false,
      ...(parent ? { parent } : {}),
    },
  ],
  counts: {
    what: {
      cards: 3,
      open: 2,
      proto: 0,
      decided: 1,
      unchallenged: 0,
      stale: 0,
      postponed: 0,
      paused: 0,
    },
  },
});

test("the header shows the breadcrumbs and the counts, and reads the index with each view read", async () => {
  let reads = 0;
  const app = await mount({ kind: "card", id: "c" }, false, {
    loadIndex: async () => {
      reads++;
      return idx("b");
    },
  });
  await app.answer(0, ok("<p>c</p>"));
  const crumbs = host.querySelector('[data-part="crumbs"]') as HTMLElement;
  expect(crumbs.textContent).toContain("…");
  expect(crumbs.querySelector('[data-part="scope-card"]')?.textContent).toBe("Gamma");
  expect(crumbs.querySelectorAll('a[data-part="crumb"]').length).toBe(2);
  expect(crumbs.querySelector('a[data-part="crumb"]')?.textContent).toBe("Home");
  expect(reads).toBe(1);
  await act(async () => app.handlers.current?.onChange());
  expect(reads).toBe(2);
});

test("hovering the line shows the full path in an overlay whose segment opens that card", async () => {
  const app = await mount({ kind: "card", id: "c" }, false, { loadIndex: async () => idx("b") });
  await app.answer(0, ok("<p>c</p>"));
  expect(host.querySelector('[data-part="crumbs-overlay"]')).toBeNull();
  await act(async () => {
    (host.querySelector('[data-part="crumbs"]') as Element).dispatchEvent(
      new window.MouseEvent("mouseover", { bubbles: true }),
    );
  });
  const overlay = host.querySelector('[data-part="crumbs-overlay"]') as HTMLElement;
  expect(overlay.textContent).toContain("Home");
  expect(overlay.textContent).toContain("Alpha");
  const alpha = [...overlay.querySelectorAll("a")].find(
    (a) => a.textContent === "Alpha",
  ) as Element;
  await click(alpha);
  expect(window.location.pathname).toBe("/map/a");
});

test("a path of two segments or fewer has no overlay", async () => {
  const app = await mount({ kind: "card", id: "what" }, false, { loadIndex: async () => idx() });
  await app.answer(0, ok("<p>what</p>"));
  await act(async () => {
    (host.querySelector('[data-part="crumbs"]') as Element).dispatchEvent(
      new window.MouseEvent("mouseover", { bubbles: true }),
    );
  });
  expect(host.querySelector('[data-part="crumbs-overlay"]')).toBeNull();
});

test("the counts strip shows the numbers of the open card's subtree", async () => {
  const app = await mount({ kind: "card", id: "what" }, false, { loadIndex: async () => idx() });
  await app.answer(0, ok("<p>what</p>"));
  const counts = host.querySelector('[data-part="counts"]') as HTMLElement;
  expect(counts.querySelector('[data-count="cards"]')?.textContent).toBe("3");
  expect(counts.querySelector('[data-count="open"]')?.textContent).toBe("2");
  expect(counts.querySelector('[data-count="stale"]')).toBeNull();
});

function type(input: HTMLInputElement, value: string) {
  return act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, value);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}
const press = (el: Element, key: string) =>
  act(async () => {
    el.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });

test("the search lists results, the arrows move, Enter opens, and Escape clears", async () => {
  const app = await mount(HOME, false, { loadIndex: async () => idx() });
  await app.answer(0, ok("<p>home</p>"));
  const input = host.querySelector('[data-part="search"] input') as HTMLInputElement;
  await type(input, "retry");
  expect(document.querySelectorAll("[data-result]").length).toBe(1);
  await type(input, "a");
  const rows = () =>
    [...document.querySelectorAll("[data-result]")].map((r) => r.getAttribute("data-result"));
  expect(rows().length).toBeGreaterThan(1);
  await press(input, "ArrowDown");
  expect(document.querySelector('[data-selected="true"]')?.getAttribute("data-result")).toBe(
    rows()[1],
  );
  await press(input, "ArrowUp");
  await press(input, "Escape");
  expect(input.value).toBe("");
  expect(rows()).toEqual([]);

  await type(input, "#b");
  expect(rows()[0]).toBe("b");
  await press(input, "Enter");
  expect(window.location.pathname).toBe("/map/b");
  expect(input.value).toBe("");
});

test("a click on a search row opens that node", async () => {
  const app = await mount(HOME, false, { loadIndex: async () => idx() });
  await app.answer(0, ok("<p>home</p>"));
  const input = host.querySelector('[data-part="search"] input') as HTMLInputElement;
  await type(input, "#alpha");
  expect(document.querySelectorAll("[data-result]").length).toBe(0);
  await type(input, "#a");
  await click(document.querySelector('[data-result="a"]') as Element);
  expect(window.location.pathname).toBe("/map/a");
});

test("a click on the id in the hero copies the id and moves nowhere", async () => {
  const copied: string[] = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (text: string) => void copied.push(text) },
  });
  const app = await mount();
  await app.answer(0, ok('<button type="button" data-copy="ui-card-hero">ui-card-hero</button>'));
  const reads = app.pending.length;
  await click(app.view().querySelector("button") as Element);
  expect(copied).toEqual(["ui-card-hero"]);
  expect(app.pending.length).toBe(reads);
});

const island = (attrs: string) =>
  `<header><div data-island="card-actions" data-card="c" ${attrs}></div><h1>C</h1></header>`;

test("a ✓ on a ghost sends the accept with the card id and reads the card again", async () => {
  const sent: { path: string; body: unknown }[] = [];
  const app = await mount({ kind: "card", id: "c" }, false, {
    send: async (path, body) => {
      sent.push({ path, body });
      return { ok: true };
    },
  });
  await app.answer(0, ok(island('data-accept="ghost"')));
  expect(host.querySelector('[data-action="remove"]')).toBeNull();
  await click(host.querySelector('[data-action="accept"]') as Element);
  expect(sent).toEqual([{ path: "/api/accept/c", body: undefined }]);
  expect(app.pending.length).toBe(2);
  await app.answer(1, ok("<h1>C</h1>"));
  expect(host.querySelector('[data-action="accept"]')).toBeNull();
});

test("a ✕ on a card with children asks one question with three answers, each with its count", async () => {
  const sent: { path: string; body: unknown }[] = [];
  const app = await mount({ kind: "card", id: "c" }, false, {
    send: async (path, body) => {
      sent.push({ path, body });
      return { ok: true };
    },
  });
  await app.answer(
    0,
    ok(
      island(
        'data-remove="card" data-children="2" data-subtree="5" data-parent="p" data-parent-title="Parent"',
      ),
    ),
  );
  expect(host.querySelector('[data-part="confirm"]')).toBeNull();
  await click(host.querySelector('[data-action="remove"]') as Element);
  const subtree = host.querySelector('[data-answer="subtree"]') as Element;
  const only = host.querySelector('[data-answer="only"]') as Element;
  expect(subtree.textContent).toContain("5 cards");
  expect(only.textContent).toContain("2 children");
  expect(only.textContent).toContain("Parent");
  await click(only);
  expect(sent).toEqual([{ path: "/api/remove/c", body: { reparent: true } }]);
  // The open card went out, so the page moves to its parent.
  expect(window.location.pathname).toBe(pathOf({ kind: "card", id: "p" }));
});

test("a card with no parent offers only the subtree answer, and cancel closes the question", async () => {
  const app = await mount({ kind: "card", id: "c" });
  await app.answer(0, ok(island('data-remove="card" data-children="1" data-subtree="2"')));
  await click(host.querySelector('[data-action="remove"]') as Element);
  expect(host.querySelector('[data-answer="only"]')).toBeNull();
  expect(host.querySelector('[data-answer="subtree"]')).not.toBeNull();
  await click(host.querySelector('[data-answer="cancel"]') as Element);
  expect(host.querySelector('[data-part="confirm"]')).toBeNull();
});

test("a card with no children keeps one plain question", async () => {
  const sent: unknown[] = [];
  const app = await mount({ kind: "card", id: "c" }, false, {
    send: async (_path, body) => {
      sent.push(body);
      return { ok: true };
    },
  });
  await app.answer(0, ok(island('data-remove="card" data-children="0" data-subtree="1"')));
  await click(host.querySelector('[data-action="remove"]') as Element);
  expect(host.querySelector('[data-answer="subtree"]')).toBeNull();
  await click(host.querySelector('[data-answer="plain"]') as Element);
  expect(sent).toEqual([{ reparent: false }]);
});

test("a write the server refuses shows its reason and leaves the card in place", async () => {
  const app = await mount({ kind: "card", id: "c" }, false, {
    send: async () => ({ ok: false, error: "nothing waits on #c" }),
  });
  await app.answer(0, ok(island('data-accept="change"')));
  await click(host.querySelector('[data-action="accept"]') as Element);
  expect(host.querySelector('[data-part="error"]')?.textContent).toBe("nothing waits on #c");
  expect(app.pending.length).toBe(1);
});

test("a ✓ on a pending removal of the open card moves the page to its parent", async () => {
  const app = await mount({ kind: "card", id: "c" });
  await app.answer(
    0,
    ok(
      island(
        'data-accept="removal" data-remove="card" data-children="0" data-subtree="1" data-parent="p" data-parent-title="P"',
      ),
    ),
  );
  await click(host.querySelector('[data-action="accept"]') as Element);
  expect(window.location.pathname).toBe(pathOf({ kind: "card", id: "p" }));
});

test("the board address draws the board from its own read, and a board signal reads it again", async () => {
  window.history.replaceState(null, "", "/board");
  let reads = 0;
  const loadBoard = async () => {
    reads++;
    return {
      columns: ["blocked", "ready", "building", "merging", "done"] as const,
      tickets: [
        {
          id: "t/1",
          title: "One",
          column: "ready" as const,
          reason: "",
          running: false,
          archived: false,
          retries: 0,
          blockers: 0,
        },
      ],
      subtrees: [],
    };
  };
  const { handlers, pending } = await mount({ kind: "board" }, false, { loadBoard });
  expect(pending).toHaveLength(0);
  expect(host.querySelector('[data-column="ready"]')?.textContent).toContain("One");
  const first = reads;
  await act(async () => handlers.current?.onBoardChange?.());
  expect(reads).toBe(first + 1);
  await act(async () => handlers.current?.onChange());
  expect(reads).toBe(first + 1);
  expect(pending).toHaveLength(0);
});
