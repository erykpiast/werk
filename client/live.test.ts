import { expect, test } from "bun:test";
import { connectLive, LIVE_PATH, type Source } from "./live";

function fakeSource() {
  const listeners = new Map<string, (event: { data?: string }) => void>();
  const state = { closed: false, url: "" };
  const source: Source = {
    onopen: null,
    addEventListener: (kind, listener) => listeners.set(kind, listener),
    close: () => {
      state.closed = true;
    },
  };
  return { source, listeners, state };
}

test("connect, map-changed and reload reach their handlers, and close closes the source", () => {
  const fake = fakeSource();
  const seen: string[] = [];
  const close = connectLive(
    {
      onConnect: () => seen.push("connect"),
      onChange: () => seen.push("change"),
      onReload: () => seen.push("reload"),
    },
    (url) => {
      fake.state.url = url;
      return fake.source;
    },
  );
  expect(fake.state.url).toBe(LIVE_PATH);
  (fake.source.onopen as () => void)();
  fake.listeners.get("map-changed")?.({});
  fake.listeners.get("reload")?.({});
  expect(seen).toEqual(["connect", "change", "reload"]);
  close();
  expect(fake.state.closed).toBe(true);
});

test("a chat event reaches onChat with its data parsed, and a broken one is dropped", () => {
  const fake = fakeSource();
  const seen: unknown[] = [];
  connectLive(
    {
      onConnect() {},
      onChange() {},
      onReload() {},
      onChat: (kind, data) => seen.push([kind, data]),
    },
    () => fake.source,
  );
  fake.listeners.get("chat-status")?.({ data: '{"turn":"a","state":"writing"}' });
  fake.listeners.get("chat-block")?.({ data: "not json" });
  fake.listeners.get("chat-token")?.({});
  expect(seen).toEqual([["chat-status", { turn: "a", state: "writing" }]]);
});

test("a question and its closing reach the chat as events", () => {
  const fake = fakeSource();
  const seen: unknown[] = [];
  connectLive(
    {
      onConnect() {},
      onChange() {},
      onReload() {},
      onChat: (kind, data) => seen.push([kind, data]),
    },
    () => fake.source,
  );
  fake.listeners.get("chat-ask")?.({ data: '{"ask":{"id":"q1"}}' });
  fake.listeners.get("chat-ask-closed")?.({ data: '{"id":"q1"}' });
  expect(seen).toEqual([
    ["chat-ask", { ask: { id: "q1" } }],
    ["chat-ask-closed", { id: "q1" }],
  ]);
});

test("an error of the source reaches onDisconnect, and a source with no error hook still connects", () => {
  const fake = fakeSource();
  const seen: string[] = [];
  connectLive(
    {
      onConnect: () => seen.push("connect"),
      onDisconnect: () => seen.push("disconnect"),
      onChange() {},
      onReload() {},
    },
    () => fake.source,
  );
  (fake.source.onerror as () => void)();
  (fake.source.onopen as () => void)();
  expect(seen).toEqual(["disconnect", "connect"]);
  expect(() =>
    connectLive({ onConnect() {}, onChange() {}, onReload() {} }, () => fake.source),
  ).not.toThrow();
  (fake.source.onerror as () => void)();
});

test("a board-changed signal reaches onBoardChange, and a page with no such handler ignores it", () => {
  const fake = fakeSource();
  const seen: string[] = [];
  connectLive(
    {
      onConnect: () => {},
      onChange: () => seen.push("change"),
      onBoardChange: () => seen.push("board"),
      onReload: () => {},
    },
    () => fake.source,
  );
  fake.listeners.get("board-changed")?.({});
  expect(seen).toEqual(["board"]);
  const bare = fakeSource();
  connectLive({ onConnect: () => {}, onChange: () => {}, onReload: () => {} }, () => bare.source);
  bare.listeners.get("board-changed")?.({});
});
