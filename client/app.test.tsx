import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { App, type AppProps } from "./app";
import { draftKey } from "./draft";
import type { LiveHandlers } from "./live";
import { HOME, type Place, pathOf, storageKey } from "./place";
import type { Read } from "./view-reader";

type Pending = { place: Place; resolve: (read: Read) => void };

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  window.history.replaceState(null, "", "/v/map");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  window.localStorage.clear();
});

const ok = (html: string): Read => ({ status: "ok", html });
const link = (id: string, text = id) => `<a href="/v/map/${id}">${text}</a>`;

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
    storage: window.localStorage,
    onReload: () => {},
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

test("the view shows what the read returns, and nothing before it lands", async () => {
  const app = await mount();
  expect(app.view().innerHTML).toBe("");
  await app.answer(0, ok("<p>home</p>"));
  expect(app.view().innerHTML).toBe("<p>home</p>");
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
  expect(window.location.pathname).toBe("/v/map");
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
  await app.answer(0, ok('<a href="/elsewhere">x</a><a href="https://example.com/v/map/a">y</a>'));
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
  const [a, b] = [...app.view().querySelectorAll("a")];
  await click(a as Element);
  await click(b as Element);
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
  window.history.replaceState(null, "", "/v/map/gone");
  const app = await mount({ kind: "card", id: "gone" }, true);
  await app.answer(0, { status: "missing", html: "<h1>Card not found</h1>" });
  expect(window.location.pathname).toBe("/v/map");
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
