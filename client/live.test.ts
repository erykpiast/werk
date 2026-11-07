import { expect, test } from "bun:test";
import { connectLive, LIVE_PATH, type Source } from "./live";

function fakeSource() {
  const listeners = new Map<string, () => void>();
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
  fake.listeners.get("map-changed")?.();
  fake.listeners.get("reload")?.();
  expect(seen).toEqual(["connect", "change", "reload"]);
  close();
  expect(fake.state.closed).toBe(true);
});
