import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PublicAsk } from "../server/chat/ask";
import type { ChatSettings } from "../server/chat/model";
import type { AnswerInput, ChatApi, SendResult, UploadResult } from "./chat-api";
import { type ChatBus, makeChatBus } from "./chat-bus";
import { ChatPane } from "./chat-pane";
import { draftKey } from "./draft";
import type { HeaderIndex } from "./header-index";

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  // Radix reads these from the browser; the test DOM has none.
  const g = globalThis as Record<string, unknown>;
  g.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  window.sessionStorage.clear();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

type Sent = {
  text: string;
  card?: string;
  turn: string;
  images?: { n: number; name: string }[];
};

function setup(
  overrides: {
    card?: string;
    result?: SendResult;
    open?: string[];
    settings?: ChatSettings;
    configure?: SendResult;
    upload?: (file: Blob) => Promise<UploadResult>;
    answer?: SendResult;
    asks?: PublicAsk[];
    commands?: string[];
    index?: HeaderIndex;
  } = {},
) {
  const sent: Sent[] = [];
  const uploaded: Blob[] = [];
  const state = { interrupts: 0, reads: 0 };
  const configured: Record<string, string>[] = [];
  const clears = { count: 0 };
  const answered: AnswerInput[] = [];
  const api: ChatApi = {
    read: async () => {
      state.reads++;
      return {
        messages: [],
        open: overrides.open ?? [],
        asks: overrides.asks ?? [],
        ...(overrides.settings ? { settings: overrides.settings } : {}),
      };
    },
    configure: async (input) => {
      configured.push(input as Record<string, string>);
      return overrides.configure ?? { ok: true };
    },
    clear: async () => {
      clears.count++;
      return { ok: true };
    },
    send: async (input) => {
      sent.push(input);
      return overrides.result ?? { ok: true };
    },
    upload: async (file) => {
      uploaded.push(file);
      return overrides.upload
        ? overrides.upload(file)
        : { ok: true, name: `s${uploaded.length}.png` };
    },
    answer: async (input) => {
      answered.push(input);
      return overrides.answer ?? { ok: true };
    },
    interrupt: async () => {
      state.interrupts++;
    },
    commands: async () => overrides.commands ?? [],
  };
  const bus = makeChatBus();
  current = bus;
  return {
    api,
    bus,
    sent,
    uploaded,
    state,
    configured,
    clears,
    answered,
    card: overrides.card,
    index: overrides.index,
  };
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
        index={s.index}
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

test("a conversation with no messages shows what a message does, and the first message takes it away", async () => {
  const s = setup();
  await mountPane(s);
  expect(host.querySelector('[data-part="chat-empty"]')?.textContent).toContain(
    "A message goes to the agent",
  );
  await act(async () => typeInto(box(), "hello"));
  await enter();
  expect(host.querySelector('[data-part="chat-empty"]')).toBeNull();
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

describe("the pulse and the stop control", () => {
  const pulse = () => host.querySelector('[data-part="pulse"]') as HTMLElement;
  const over = (el: Element) =>
    act(async () => {
      el.dispatchEvent(new window.Event("pointerover", { bubbles: true }));
    });
  const out = (el: Element) =>
    act(async () => {
      el.dispatchEvent(new window.Event("pointerout", { bubbles: true }));
    });
  const stopIcon = () => host.querySelector('[data-part="stop-icon"]');

  test("the header row holds no button named Interrupt", async () => {
    const s = setup();
    await mountPane(s);
    await event("chat-turn-start", { turn: "srv-1" });
    const names = [...host.querySelectorAll('[data-row="chat-header"] button')].map(
      (b) => b.textContent,
    );
    expect(names).not.toContain("Interrupt");
  });

  test("with no turn running, the dot is still, and hovering it shows nothing", async () => {
    const s = setup();
    await mountPane(s);
    expect(pulse().tagName).toBe("SPAN");
    expect(pulse().getAttribute("data-mode")).toBe("still");
    await over(pulse());
    expect(stopIcon()).toBeNull();
    expect(host.querySelector('[data-row="chat-header"] [data-part="pulse"][role]')).toBeNull();
  });

  test("while a turn runs the dot pulses, turns into a stop icon under the pointer, and a click interrupts", async () => {
    const s = setup();
    await mountPane(s);
    await event("chat-turn-start", { turn: "srv-1" });
    expect(pulse().getAttribute("data-mode")).toBe("pulse");
    expect(pulse().className).toContain("animate-pulse");
    expect(stopIcon()).toBeNull();
    await over(pulse());
    expect(pulse().getAttribute("data-mode")).toBe("stop");
    expect(stopIcon()).not.toBeNull();
    await act(async () => pulse().click());
    expect(s.state.interrupts).toBe(1);
    await out(pulse());
    expect(stopIcon()).toBeNull();
  });

  test("the pointer over the state text also shows the stop icon", async () => {
    const s = setup();
    await mountPane(s);
    await event("chat-turn-start", { turn: "srv-1" });
    await over(host.querySelector('[data-part="state"]') as Element);
    expect(stopIcon()).not.toBeNull();
  });

  test("keyboard focus on the dot shows the stop icon", async () => {
    const s = setup();
    await mountPane(s);
    await event("chat-turn-start", { turn: "srv-1" });
    await act(async () => pulse().focus());
    expect(stopIcon()).not.toBeNull();
    await act(async () => pulse().blur());
    expect(stopIcon()).toBeNull();
  });

  test("the turn state keeps its full text in its title", async () => {
    const s = setup();
    await mountPane(s);
    await event("chat-turn-start", { turn: "srv-1" });
    const state = host.querySelector('[data-part="state"]') as HTMLElement;
    expect(state.getAttribute("title")).toBe(state.textContent);
    expect(state.className).toContain("truncate");
  });

  test("the dead mark sits in the header row", async () => {
    const s = setup();
    await mountPane(s);
    await event("chat-dead", { error: "boom" });
    expect(host.querySelector('[data-row="chat-header"] [data-part="dead"]')).not.toBeNull();
  });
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

describe("pasted images", () => {
  const paste = (...files: File[]) =>
    act(async () => {
      const data = { files };
      const evt = new window.Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(evt, "clipboardData", { value: data });
      box().dispatchEvent(evt);
    });
  const png = (name = "shot.png") =>
    new File([new Uint8Array([0x89, 0x50])], name, { type: "image/png" });
  const chipsOf = () => [...host.querySelectorAll('[data-part="chip"]')];

  test("a paste puts a token at the caret and a chip, and uploads at once", async () => {
    const s = setup();
    await mountPane(s);
    await act(async () => typeInto(box(), "see "));
    await paste(png());
    expect(box().value).toBe("see [Image #1]");
    expect(chipsOf()).toHaveLength(1);
    expect(chipsOf()[0]?.getAttribute("data-status")).toBe("done");
    expect(s.uploaded).toHaveLength(1);
  });

  test("the chip shows a spinner while the upload runs, and the send waits for it", async () => {
    let finish: (r: UploadResult) => void = () => {};
    const s = setup({ upload: () => new Promise((resolve) => (finish = resolve)) });
    await mountPane(s);
    await paste(png());
    expect(host.querySelector('[data-part="spinner"]')).not.toBeNull();
    await act(async () => typeInto(box(), `${box().value} look`));
    await enter();
    expect(s.sent).toHaveLength(0);
    await act(async () => finish({ ok: true, name: "late.png" }));
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]?.images).toEqual([{ n: 1, name: "late.png" }]);
    expect(host.querySelector('[data-part="chip"]')).toBeNull();
    expect(host.querySelector('[data-part="message-image"]')?.textContent).toContain("Image #1");
  });

  test("a refused upload shows its reason on the chip, and the send leaves it out", async () => {
    const s = setup({ upload: async () => ({ ok: false, error: "the file is not a PNG" }) });
    await mountPane(s);
    await paste(png("notes.png"));
    expect(host.querySelector('[data-part="chip-reason"]')?.textContent).toBe(
      "the file is not a PNG",
    );
    await enter();
    await act(async () => typeInto(box(), "words"));
    await enter();
    expect(s.sent[0]?.images).toBeUndefined();
  });

  test("an image over 20 MB is refused on its chip before any upload", async () => {
    const s = setup();
    await mountPane(s);
    const big = png();
    Object.defineProperty(big, "size", { value: 21 * 1024 * 1024 });
    await paste(big);
    expect(host.querySelector('[data-part="chip-reason"]')?.textContent).toContain("20 MB");
    expect(s.uploaded).toHaveLength(0);
  });

  test("removing chip 1 of two removes its token and renumbers the second to Image #1", async () => {
    const s = setup();
    await mountPane(s);
    await paste(png("a.png"));
    await paste(png("b.png"));
    expect(box().value).toBe("[Image #1][Image #2]");
    await act(async () =>
      (host.querySelector('[aria-label="Remove Image #1"]') as HTMLElement).click(),
    );
    expect(box().value).toBe("[Image #1]");
    expect(chipsOf()).toHaveLength(1);
    await enter();
    expect(s.sent[0]?.images).toEqual([{ n: 1, name: "s2.png" }]);
  });

  test("a non-image paste is left to the textarea", async () => {
    const s = setup();
    await mountPane(s);
    await paste(new File(["x"], "a.txt", { type: "text/plain" }));
    expect(chipsOf()).toHaveLength(0);
    expect(s.uploaded).toHaveLength(0);
  });

  test("a drop on the pane takes the images", async () => {
    const s = setup();
    await mountPane(s);
    await act(async () => {
      const data = { files: [png()], types: ["Files"] };
      const evt = new window.Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(evt, "dataTransfer", { value: data });
      host.querySelector('[data-island="chat"]')?.dispatchEvent(evt);
    });
    expect(box().value).toBe("[Image #1]");
    expect(chipsOf()).toHaveLength(1);
  });
});

describe("the model, the effort and the context pie", () => {
  const settings: ChatSettings = {
    model: "claude-sonnet-5-5[1m]",
    advisor: "claude-opus-5-5",
    effort: "high",
    used: 70_000,
    window: 200_000,
  };
  const pie = () => host.querySelector('[data-part="context-pie"]') as HTMLElement;
  const select = (part: string) => host.querySelector(`[data-part="${part}"]`) as HTMLButtonElement;
  const selected = (part: string) => select(part).getAttribute("data-value");
  const popover = () => document.body.querySelector('[data-part="context-popover"]');
  const clearButton = () =>
    [...document.body.querySelectorAll("button")].find((b) => b.textContent === "Clear context");
  const connect = () => act(async () => current?.emit({ type: "connect" }));
  /** Opens a shadcn select with the keyboard and clicks the option with this label. */
  const pick = async (part: string, label: string) => {
    await act(async () => {
      select(part).dispatchEvent(
        new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    const option = [...document.body.querySelectorAll('[role="option"]')].find(
      (o) => o.textContent === label,
    ) as HTMLElement;
    await act(async () => option.click());
  };

  test("the saved values show before any message", async () => {
    const s = setup({
      settings: { ...settings, model: "claude-opus-5-5", advisor: "", effort: "max" },
    });
    await mountPane(s);
    await connect();
    expect(selected("model")).toBe("opus");
    expect(selected("effort")).toBe("max");
    expect(pie().getAttribute("data-percent")).toBe("35");
  });

  test("70,000 tokens of 200,000 draw a yellow pie at 35%, and a live event moves it", async () => {
    const s = setup({ settings });
    await mountPane(s);
    await connect();
    expect(pie().getAttribute("data-color")).toBe("yellow");
    expect(pie().getAttribute("data-percent")).toBe("35");
    await event("chat-settings", { settings: { ...settings, used: 150_000 } });
    expect(pie().getAttribute("data-color")).toBe("red");
  });

  test("picking Opus sends the model, and picking an effort sends the effort", async () => {
    const s = setup({ settings });
    await mountPane(s);
    await connect();
    await pick("model", "Opus");
    await pick("effort", "Low");
    expect(s.configured).toEqual([{ model: "claude-opus-5-5", advisor: "" }, { effort: "low" }]);
  });

  test("a refused change shows the error", async () => {
    const s = setup({ settings, configure: { ok: false, error: "a turn is open" } });
    await mountPane(s);
    await connect();
    await pick("effort", "Low");
    expect(host.querySelector('[data-part="error"]')?.textContent).toBe("a turn is open");
  });

  test("the selectors and Clear context wait while a turn is open", async () => {
    const s = setup({ settings });
    await mountPane(s);
    await act(async () => typeInto(box(), "Hello"));
    await enter();
    expect(select("model").disabled).toBe(true);
    expect(select("effort").disabled).toBe(true);
    await act(async () => pie().click());
    expect(popover()).not.toBeNull();
    expect(clearButton()?.disabled).toBe(true);
  });

  test("the popover shows the percentage, and Clear context empties the shown chat", async () => {
    const s = setup({ settings });
    await mountPane(s);
    await connect();
    await event("chat-turn-start", { turn: "t1" });
    await event("chat-block", { turn: "t1", id: "b1", block: "text", text: "Old reply" });
    await event("chat-turn-end", { turn: "t1", durationMs: 1000, costUsd: 0 });
    expect(host.textContent).toContain("Old reply");
    await act(async () => pie().click());
    expect(document.body.querySelector('[data-part="context-percent"]')?.textContent).toContain(
      "35%",
    );
    await act(async () => clearButton()?.click());
    expect(s.clears.count).toBe(1);
    expect(host.textContent).not.toContain("Old reply");
    expect(popover()).toBeNull();
  });

  test("a clear from another page empties this page's chat", async () => {
    const s = setup({ settings });
    await mountPane(s);
    await event("chat-turn-start", { turn: "t1" });
    await event("chat-block", { turn: "t1", id: "b1", block: "text", text: "Old reply" });
    await event("chat-cleared", {});
    expect(host.textContent).not.toContain("Old reply");
  });
});

describe("the question bar", () => {
  const call: PublicAsk = {
    id: "q1",
    tool: "Bash",
    call: '{\n  "command": "curl example.com"\n}',
    reason: "A network call",
    rule: undefined,
    form: undefined,
  };
  const form: PublicAsk = {
    id: "q2",
    tool: "AskUserQuestion",
    call: "{}",
    reason: "",
    rule: undefined,
    form: {
      questions: [
        {
          question: "Which store?",
          header: "Store",
          multi: false,
          options: [
            { label: "File", description: "One file" },
            { label: "Database", description: "A server" },
          ],
        },
      ],
    },
  };
  const bar = () => host.querySelector('[data-part="ask-bar"]');
  const button = (name: string) =>
    [...host.querySelectorAll("button")].find((b) => b.textContent?.startsWith(name)) as
      | HTMLButtonElement
      | undefined;
  const key = (init: KeyboardEventInit, target: EventTarget = window) =>
    act(async () => {
      target.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, ...init }));
    });

  test("shows the tool, the whole call and the reason, and no Always allow without a rule", async () => {
    const s = setup({ asks: [call] });
    await mountPane(s);
    await act(async () => s.bus.emit({ type: "connect" }));
    expect(host.querySelector('[data-part="ask-tool"]')?.textContent).toBe("Bash");
    expect(host.querySelector('[data-part="ask-call"]')?.textContent).toContain("curl example.com");
    expect(host.querySelector('[data-part="ask-reason"]')?.textContent).toBe("A network call");
    expect(button("Allow once")).toBeDefined();
    expect(button("Deny")).toBeDefined();
    expect(button("Always allow")).toBeUndefined();
  });

  test("shows Always allow with its rule when a suggestion came", async () => {
    const s = setup();
    await mountPane(s);
    await event("chat-ask", { ask: { ...call, rule: "Bash(curl:*)" } });
    expect(button("Always allow")?.textContent).toContain("Bash(curl:*)");
    await act(async () => button("Always allow")?.click());
    expect(s.answered).toEqual([{ id: "q1", decision: "always" }]);
  });

  test("one click disables the bar, and the event that closes the question removes it", async () => {
    const s = setup();
    await mountPane(s);
    await event("chat-ask", { ask: call });
    await act(async () => button("Allow once")?.click());
    await act(async () => button("Allow once")?.click());
    expect(s.answered).toEqual([{ id: "q1", decision: "allow" }]);
    expect(button("Allow once")?.disabled).toBe(true);
    await event("chat-ask-closed", { id: "q1" });
    expect(bar()).toBeNull();
  });

  test("a refused answer keeps the bar and shows the error", async () => {
    const s = setup({ answer: { ok: false, error: "the question is closed" } });
    await mountPane(s);
    await event("chat-ask", { ask: call });
    await act(async () => button("Deny")?.click());
    expect(bar()).not.toBeNull();
    expect(host.querySelector('[data-part="error"]')?.textContent).toBe("the question is closed");
    expect(button("Deny")?.disabled).toBe(false);
  });

  test("several questions stack, and Cmd+Enter allows and Escape denies the first", async () => {
    const s = setup();
    await mountPane(s);
    await event("chat-ask", { ask: call });
    await event("chat-ask", { ask: { ...call, id: "q3" } });
    expect(host.querySelectorAll('[data-part="ask"]').length).toBe(2);
    await key({ key: "Enter", metaKey: true });
    await key({ key: "Escape" });
    // The first question is taken by the allow, so the Escape that follows does not answer it again.
    expect(s.answered).toEqual([{ id: "q1", decision: "allow" }]);
    await event("chat-ask-closed", { id: "q1" });
    await key({ key: "Escape" });
    expect(s.answered.at(-1)).toEqual({ id: "q3", decision: "deny" });
  });

  test("the composer ignores Enter while Cmd or Ctrl is held", async () => {
    const s = setup();
    await mountPane(s);
    await act(async () => typeInto(box(), "hello"));
    for (const mod of [{ metaKey: true }, { ctrlKey: true }]) {
      await act(async () => {
        box().dispatchEvent(
          new window.KeyboardEvent("keydown", {
            key: "Enter",
            bubbles: true,
            cancelable: true,
            ...mod,
          }),
        );
      });
    }
    expect(s.sent).toEqual([]);
  });

  test("a question form sends the picks, and the picks survive a remount", async () => {
    const s = setup();
    await mountPane(s);
    await event("chat-ask", { ask: form });
    expect(host.textContent).toContain("A. File");
    expect(host.textContent).toContain("One file");
    expect(host.textContent).toContain("C. Other");
    const radios = host.querySelectorAll('input[type="radio"]');
    await act(async () => (radios[1] as HTMLInputElement).click());
    act(() => root.unmount());
    root = createRoot(host);
    await mountPane(s);
    await event("chat-ask", { ask: form });
    expect((host.querySelectorAll('input[type="radio"]')[1] as HTMLInputElement).checked).toBe(
      true,
    );
    await act(async () => button("Submit answer")?.click());
    expect(s.answered).toEqual([
      { id: "q2", decision: "answer", picks: [{ labels: ["Database"], other: "" }] },
    ]);
  });

  test("Decline refuses the form", async () => {
    const s = setup();
    await mountPane(s);
    await event("chat-ask", { ask: { ...form, id: "q9" } });
    await act(async () => button("Decline")?.click());
    expect(s.answered).toEqual([{ id: "q9", decision: "deny" }]);
  });
});

// The composer menus. See #chat-composer-menus.
const menu = () => host.querySelector('[data-part="composer-menu"]');
const shown = () =>
  [...host.querySelectorAll('[data-part="composer-menu"] [data-item]')].map((el) =>
    el.getAttribute("data-item"),
  );
const key = (name: string) =>
  act(async () => {
    box().dispatchEvent(
      new window.KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
    );
  });
async function typeWord(value: string) {
  await act(async () => {
    typeInto(box(), value);
    box().setSelectionRange(value.length, value.length);
    box().dispatchEvent(new window.Event("select", { bubbles: true }));
  });
}

const indexOf = (...rows: [string, string][]): HeaderIndex => ({
  counts: {},
  nodes: rows.map(([id, title]) => ({
    id,
    kind: "card",
    title,
    why: "",
    finding: "",
    status: "decided",
    stale: false,
    postponed: false,
  })),
});

test("a slash lists every command the agent named, and more text keeps the matching ones", async () => {
  const s = setup({ commands: ["review", "compact"] });
  await mountPane(s);
  await typeWord("/");
  expect(shown()).toEqual(["review", "compact"]);
  await typeWord("/re");
  expect(shown()).toEqual(["review"]);
});

test("a slash opens no menu before an agent named commands", async () => {
  const s = setup();
  await mountPane(s);
  await typeWord("/");
  expect(menu()).toBeNull();
});

test("a path and a backtick before the slash open no menu", async () => {
  const s = setup({ commands: ["src", "review"] });
  await mountPane(s);
  await typeWord("/src/app");
  expect(menu()).toBeNull();
  await typeWord("`/");
  expect(menu()).toBeNull();
});

test("choosing a card id writes the id and one space, and the caret sits after the space", async () => {
  const s = setup({ index: indexOf(["how", "Build rules"], ["what", "Requirements"]) });
  await mountPane(s);
  await typeWord("#how");
  expect(shown()).toEqual(["how"]);
  await key("Enter");
  expect(box().value).toBe("#how ");
  expect(box().selectionStart).toBe(5);
  expect(s.sent).toEqual([]);
  expect(menu()).toBeNull();
});

test("the arrows move, Tab chooses, and Escape closes the menu", async () => {
  const s = setup({ commands: ["review", "revert"] });
  await mountPane(s);
  await typeWord("/re");
  await key("ArrowDown");
  expect(host.querySelector('[data-selected="true"]')?.getAttribute("data-item")).toBe("revert");
  await key("Escape");
  expect(menu()).toBeNull();
  await typeWord("/r");
  await key("ArrowDown");
  await key("Tab");
  expect(box().value).toBe("/revert ");
});

const textBlock = (turn: string, id: string, words: string) =>
  event("chat-block", { turn, id, block: "text", text: words });

test("a reply that ends in a Next say line shows a button, a click sends it, and the draft stays", async () => {
  const s = setup({ card: "retry" });
  await mountPane(s);
  await act(async () => typeInto(box(), "half written"));
  await event("chat-turn-start", { turn: "a" });
  await textBlock("a", "m:0", 'Done.\n\n**Next: say "merge it"**');
  const button = host.querySelector('[data-part="next-button"]') as HTMLButtonElement;
  expect(button.textContent).toBe("merge it");
  await act(async () => button.click());
  expect(s.sent).toHaveLength(1);
  expect(s.sent[0]).toMatchObject({ text: "merge it", card: "retry" });
  expect(s.sent[0]?.images).toBeUndefined();
  expect(box().value).toBe("half written");
  // The person's message opened a later turn, so no button of the earlier turn is left.
  expect(host.querySelector('[data-part="next-button"]')).toBeNull();
});

test("a Next line that offers several replies shows one button each, and a click marks the send", async () => {
  const s = setup();
  await mountPane(s);
  await event("chat-turn-start", { turn: "a" });
  await textBlock("a", "m:0", 'Next: reply "go, 1" or "go, 2".');
  const buttons = () => [...host.querySelectorAll('[data-part="next-button"]')];
  expect(buttons().map((b) => b.textContent)).toEqual(["go, 1", "go, 2"]);
  await act(async () => (buttons()[1] as HTMLElement).click());
  expect(s.sent[0]).toMatchObject({ text: "go, 2", button: true });
  expect(buttons()).toHaveLength(0);
});

test("a typed message is sent with button false", async () => {
  const s = setup();
  await mountPane(s);
  await act(async () => typeInto(box(), "hello"));
  await key("Enter");
  expect(s.sent[0]).toMatchObject({ text: "hello", button: false });
});

test("a reply that ends in another wording shows no button", async () => {
  const s = setup();
  await mountPane(s);
  await event("chat-turn-start", { turn: "a" });
  await textBlock("a", "m:0", "Next: merge it");
  expect(host.querySelector('[data-part="next-button"]')).toBeNull();
});

test("a refused click returns the buttons and shows the error", async () => {
  const s = setup({ result: { ok: false, error: "nope" } });
  await mountPane(s);
  await event("chat-turn-start", { turn: "a" });
  await textBlock("a", "m:0", 'Next: reply "go"');
  await act(async () => (host.querySelector('[data-part="next-button"]') as HTMLElement).click());
  expect(host.querySelector('[data-part="error"]')?.textContent).toBe("nope");
  expect(host.querySelector('[data-part="next-button"]')).not.toBeNull();
});

test("two Bash calls draw one closed line, and opening it shows every call with its output", async () => {
  const s = setup();
  await mountPane(s);
  await event("chat-turn-start", { turn: "a" });
  const call = (id: string, command: string) =>
    event("chat-block", {
      turn: "a",
      id,
      block: "tool call",
      text: `Bash ${JSON.stringify({ command })}`,
    });
  await call("c1", "ls");
  await call("c2", "werk show retry");
  await event("chat-block", { turn: "a", id: "c2:result", block: "tool result", text: "the card" });
  const tools = host.querySelector('[data-part="tools"]') as HTMLDetailsElement;
  expect(tools.open).toBe(false);
  expect(tools.querySelector("summary")?.textContent).toBe("Bash werk show retry · 2 calls");
  expect(tools.textContent).toContain("the card");
  expect(tools.querySelectorAll("pre")).toHaveLength(3);
});

test("a task list of two shows the background line under the log, and a list of zero hides it", async () => {
  const s = setup();
  await mountPane(s);
  expect(host.querySelector('[data-part="background"]')).toBeNull();
  await event("chat-tasks", { count: 2 });
  expect(host.querySelector('[data-part="background"]')?.textContent).toContain("2 background");
  expect(host.querySelector('[data-part="pulse"]')?.className).toContain("animate-pulse");
  await event("chat-tasks", { count: 0 });
  expect(host.querySelector('[data-part="background"]')).toBeNull();
});
