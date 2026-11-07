import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ChatApi, SendResult } from "./chat-api";
import { type ChatBus, makeChatBus } from "./chat-bus";
import { ChatPane } from "./chat-pane";
import { draftKey } from "./draft";

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  window.sessionStorage.clear();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

type Sent = { text: string; card?: string; turn: string };

function setup(overrides: { card?: string; result?: SendResult; open?: string[] } = {}) {
  const sent: Sent[] = [];
  const state = { interrupts: 0, reads: 0 };
  const api: ChatApi = {
    read: async () => {
      state.reads++;
      return { messages: [], open: overrides.open ?? [] };
    },
    send: async (input) => {
      sent.push(input);
      return overrides.result ?? { ok: true };
    },
    interrupt: async () => {
      state.interrupts++;
    },
  };
  const bus = makeChatBus();
  current = bus;
  return { api, bus, sent, state, card: overrides.card };
}

async function mountPane(s: ReturnType<typeof setup>) {
  await act(async () =>
    root.render(
      <ChatPane
        project="shop"
        card={s.card}
        api={s.api}
        bus={s.bus as ChatBus}
        session={window.sessionStorage}
      />,
    ),
  );
}

const box = () => host.querySelector('[data-part="composer"]') as HTMLTextAreaElement;
const log = () => host.querySelector('[data-part="chat-log"]') as HTMLElement;

function typeInto(el: HTMLTextAreaElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
  set?.call(el, value);
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
}
const enter = (shiftKey = false) =>
  act(async () => {
    box().dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key: "Enter",
        shiftKey,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
const event = (kind: string, data: unknown) =>
  act(async () => {
    current?.emit({ type: "event", kind, data });
  });

/** The bus of the pane under test. */
let current: ChatBus | undefined;

test("the pane holds the log, then the header row with a border above it, then the composer", async () => {
  const s = setup();
  await mountPane(s);
  const parts = [...(host.querySelector('[data-island="chat"]') as Element).children];
  expect(parts.map((p) => p.getAttribute("data-part") ?? p.getAttribute("data-row"))).toEqual([
    "chat-log",
    "chat-header",
    "composer",
  ]);
  expect(parts[1]?.className).toContain("border-t");
});

test("Enter sends the message with the open card and a new turn name, and the message draws at once", async () => {
  const s = setup({ card: "retry" });
  await mountPane(s);
  await act(async () => typeInto(box(), "Make it three tries"));
  await enter();
  expect(s.sent).toHaveLength(1);
  expect(s.sent[0]).toMatchObject({ text: "Make it three tries", card: "retry" });
  expect(s.sent[0]?.turn).toMatch(/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/);
  expect(box().value).toBe("");
  expect(host.querySelector('[data-part="message"]')?.textContent).toBe("Make it three tries");
  expect(host.querySelector('[data-part="waits"]')?.textContent).toContain(
    "waits for the reply above",
  );
});

test("Shift+Enter and an empty draft send nothing", async () => {
  const s = setup();
  await mountPane(s);
  await enter();
  await act(async () => typeInto(box(), "x"));
  await enter(true);
  expect(s.sent).toHaveLength(0);
});

test("a refused send leaves the thread and returns its words to the composer with the error", async () => {
  const s = setup({ result: { ok: false, error: "the chat is closed" } });
  await mountPane(s);
  await act(async () => typeInto(box(), "hello"));
  await enter();
  expect(host.querySelector('[data-part="message"]')).toBeNull();
  expect(box().value).toBe("hello");
  expect(host.querySelector('[data-part="error"]')?.textContent).toBe("the chat is closed");
});

test("the turns worked example, with Markdown, a code box, the header and the end line", async () => {
  const s = setup();
  await mountPane(s);
  const send = async (text: string) => {
    await act(async () => typeInto(box(), text));
    await enter();
  };
  await send("A");
  await send("B");
  const [a, b] = s.sent.map((x) => x.turn) as [string, string];
  expect(host.querySelectorAll('[data-part="waits"]')).toHaveLength(2);

  await event("chat-turn-start", { turn: a });
  expect(host.querySelectorAll('[data-part="waits"]')).toHaveLength(1);
  await event("chat-status", { turn: a, state: "writing", seconds: 3, tokens: 42 });
  const header = host.querySelector('[data-row="chat-header"]') as HTMLElement;
  expect(header.textContent).toContain("writing");
  expect(header.textContent).toContain("42 tokens");
  expect(header.textContent).toMatch(/\ds/);

  await event("chat-token", { turn: a, id: "m:0", text: "Here:\n\n```ts\nconst x = 1" });
  expect(host.querySelector(`[data-turn="${a}"] .code-box`)).not.toBeNull();
  await event("chat-block", {
    turn: a,
    id: "m:0",
    block: "text",
    text: "Here:\n\n```ts\nconst x = 1\n```",
  });
  await event("chat-block", { turn: a, id: "m:1", block: "text", text: "part 2" });
  const order = [...host.querySelectorAll("[data-turn]")].map((el) => el.getAttribute("data-turn"));
  expect(order).toEqual([a, b]);
  expect(host.querySelector(`[data-turn="${a}"]`)?.textContent).toContain("part 2");
  expect(host.querySelector(`[data-turn="${b}"]`)?.textContent).not.toContain("part 2");

  await event("chat-turn-end", { turn: a, durationMs: 12000, costUsd: 0.04 });
  expect(host.querySelector(`[data-turn="${a}"] [data-part="turn-end"]`)?.textContent).toBe(
    "12s · $0.04",
  );
  await event("chat-turn-start", { turn: b });
  expect(host.querySelector('[data-part="waits"]')).toBeNull();
});

test("the interrupt button stops the running turn, and is off while nothing runs", async () => {
  const s = setup();
  await mountPane(s);
  const button = () => host.querySelector('[data-row="chat-header"] button') as HTMLButtonElement;
  expect(button().disabled).toBe(true);
  await event("chat-turn-start", { turn: "srv-1" });
  expect(button().disabled).toBe(false);
  await act(async () => button().click());
  expect(s.state.interrupts).toBe(1);
});

test("each connect reads the conversation again and draws it", async () => {
  const s = setup();
  s.api.read = async () => ({
    messages: [
      { n: 0, speaker: "person", kind: "spoken", text: "earlier" },
      { n: 1, speaker: "agent", kind: "spoken", text: "**bold** answer" },
    ],
    open: [],
  });
  await mountPane(s);
  await act(async () => s.bus.emit({ type: "connect" }));
  expect(host.querySelector('[data-part="message"]')?.textContent).toBe("earlier");
  expect(host.querySelector('[data-part="reply"] strong')?.textContent).toBe("bold");
});

test("a stashed draft is back in the composer after a reload", async () => {
  window.sessionStorage.setItem(draftKey("shop"), "kept");
  const s = setup();
  await mountPane(s);
  expect(box().value).toBe("kept");
  expect(window.sessionStorage.getItem(draftKey("shop"))).toBeNull();
  expect(s.bus.draft()).toBe("kept");
});

function scrollBox(el: HTMLElement, height: number) {
  let top = 0;
  Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => height });
  Object.defineProperty(el, "clientHeight", { configurable: true, get: () => 100 });
  Object.defineProperty(el, "scrollTop", {
    configurable: true,
    get: () => top,
    set: (v: number) => {
      top = v;
    },
  });
}

test("on open the log scrolls to the bottom; later it follows only from the bottom", async () => {
  const s = setup();
  s.api.read = async () => ({
    messages: [{ n: 0, speaker: "person", kind: "spoken", text: "q" }],
    open: [],
  });
  await mountPane(s);
  scrollBox(log(), 1000);
  await act(async () => s.bus.emit({ type: "connect" }));
  expect(log().scrollTop).toBe(1000);

  // Scrolled up: a new message does not move the view.
  log().scrollTop = 0;
  scrollBox(log(), 1200);
  await event("chat-block", { turn: "srv-1", id: "a:0", block: "text", text: "new" });
  expect(log().scrollTop).toBe(0);

  // At the bottom: it does.
  log().scrollTop = 1100;
  await event("chat-block", { turn: "srv-1", id: "a:1", block: "text", text: "newer" });
  expect(log().scrollTop).toBe(1200);
});

test("a death shows the dead mark in the header row and the whole error in the pane, until the next agent", async () => {
  const s = setup();
  await mountPane(s);
  const long = `first line\n${"x".repeat(300)}`;
  await event("chat-turn-start", { turn: "a" });
  await event("chat-turn-end", {
    turn: "a",
    durationMs: 0,
    costUsd: 0,
    error: long,
    exit: "the agent exited before the reply ended",
  });
  await event("chat-dead", { error: long });
  const header = host.querySelector('[data-row="chat-header"]') as Element;
  expect(header.querySelector('[data-part="dead"]')).not.toBeNull();
  const pane = host.querySelector('[data-part="dead-error"]') as Element;
  expect(pane.querySelector("details")).not.toBeNull();
  expect(pane.querySelector("pre")?.textContent).toBe(long);
  expect(host.querySelector('[data-part="exit"]')?.textContent).toBe(
    "the agent exited before the reply ended. Your message was not delivered. Send it again.",
  );
  await event("chat-alive", {});
  expect(host.querySelector('[data-part="dead"]')).toBeNull();
  expect(host.querySelector('[data-part="dead-error"]')).toBeNull();
});

test("a short one-line error shows without a fold", async () => {
  const s = setup();
  await mountPane(s);
  await event("chat-dead", { error: "boom" });
  const pane = host.querySelector('[data-part="dead-error"]') as Element;
  expect(pane.querySelector("details")).toBeNull();
  expect(pane.querySelector("pre")?.textContent).toBe("boom");
});
