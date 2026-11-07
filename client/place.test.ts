import { expect, test } from "bun:test";
import {
  HOME,
  isPlainClick,
  type Place,
  pathOf,
  placeOf,
  readPathOf,
  samePlace,
  startPlace,
  storageKey,
} from "./place";

const card = (id: string): Place => ({ kind: "card", id });

test("a place and its address go both ways", () => {
  expect(pathOf(HOME)).toBe("/v/map");
  expect(pathOf(card("a:opt0"))).toBe("/v/map/a%3Aopt0");
  expect(placeOf("/v/map")).toEqual(HOME);
  expect(placeOf("/v/map/a%3Aopt0")).toEqual(card("a:opt0"));
  expect(placeOf("/")).toBe("bare");
  expect(placeOf("/elsewhere")).toBeUndefined();
});

test("the read address of a place is the home read or the card read", () => {
  expect(readPathOf(HOME)).toBe("/api/home");
  expect(readPathOf(card("a b"))).toBe("/api/card/a%20b");
});

test("the stored place is kept per project", () => {
  expect(storageKey("p1")).not.toBe(storageKey("p2"));
});

test("the bare address restores the stored card, and opens the home with nothing stored", () => {
  expect(startPlace("/", "checkout")).toEqual({ place: card("checkout"), restored: true });
  expect(startPlace("/", null)).toEqual({ place: HOME, restored: false });
});

test("an address that names a place wins over the stored one", () => {
  expect(startPlace("/v/map/other", "checkout")).toEqual({ place: card("other"), restored: false });
  expect(startPlace("/v/map", "checkout")).toEqual({ place: HOME, restored: false });
  expect(startPlace("/weird", "checkout")).toEqual({ place: HOME, restored: false });
});

test("only a plain left click opens a place inside the page", () => {
  const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  expect(isPlainClick({ ...plain, defaultPrevented: false })).toBe(true);
  expect(isPlainClick({ ...plain, defaultPrevented: true })).toBe(false);
  expect(isPlainClick({ ...plain, button: 1, defaultPrevented: false })).toBe(false);
  for (const key of ["metaKey", "ctrlKey", "shiftKey", "altKey"] as const) {
    expect(isPlainClick({ ...plain, [key]: true, defaultPrevented: false })).toBe(false);
  }
});

test("two places are the same when their addresses are", () => {
  expect(samePlace(card("a"), card("a"))).toBe(true);
  expect(samePlace(card("a"), HOME)).toBe(false);
});
