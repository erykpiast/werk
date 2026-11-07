import { expect, test } from "bun:test";
import { CHAT_DEFAULT, CHAT_MIN, clampChat, LEFT_MIN, storedChat } from "./pane-width";

test("a drag keeps the chat pane at its minimum and the left pane at its own", () => {
  expect(clampChat(584, 1400)).toBe(584);
  expect(clampChat(100, 1400)).toBe(CHAT_MIN);
  expect(clampChat(5000, 1400)).toBe(1400 - LEFT_MIN);
});

test("a window narrower than both minimums keeps the chat minimum", () => {
  expect(clampChat(500, 600)).toBe(CHAT_MIN);
});

test("a stored width is restored, and anything unusable gives the default", () => {
  expect(storedChat("584")).toBe(584);
  expect(storedChat("100")).toBe(CHAT_MIN);
  expect(storedChat(null)).toBe(CHAT_DEFAULT);
  expect(storedChat("wide")).toBe(CHAT_DEFAULT);
});
