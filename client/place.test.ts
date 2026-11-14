import { expect, test } from "bun:test";
import {
  BOARD,
  HOME,
  isPlainClick,
  type Place,
  pathOf,
  placeOf,
  planDrawerOfHash,
  planDrawerPath,
  planOfHash,
  planPath,
  readPathOf,
  samePlace,
  startPlace,
  storageKey,
} from "./place";

const card = (id: string): Place => ({ kind: "card", id });

test("a place and its address go both ways", () => {
  expect(pathOf(HOME)).toBe("/map");
  expect(pathOf(card("a:opt0"))).toBe("/map/a%3Aopt0");
  expect(placeOf("/map")).toEqual(HOME);
  expect(placeOf("/map/a%3Aopt0")).toEqual(card("a:opt0"));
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
  expect(startPlace("/map/other", "checkout")).toEqual({ place: card("other"), restored: false });
  expect(startPlace("/map", "checkout")).toEqual({ place: HOME, restored: false });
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

test("the board is a place with its own address and its own JSON read", () => {
  expect(pathOf(BOARD)).toBe("/board");
  expect(placeOf("/board")).toEqual(BOARD);
  expect(readPathOf(BOARD)).toBe("/api/board");
  expect(startPlace("/board", "stored")).toEqual({ place: BOARD, restored: false });
});

test("a ticket place and its address go both ways, and its read address is the ticket read", () => {
  const ticket: Place = { kind: "ticket", id: "fx/6" };
  expect(pathOf(ticket)).toBe("/board/fx%2F6");
  expect(placeOf("/board/fx%2F6")).toEqual(ticket);
  expect(readPathOf(ticket)).toBe("/api/ticket/fx%2F6");
  expect(startPlace("/board/fx%2F6", null)).toEqual({ place: ticket, restored: false });
});

test("a plan address names its subtree and reads back", () => {
  expect(planPath("a b")).toBe("/board#plan-a%20b");
  expect(planOfHash("#plan-a%20b")).toBe("a b");
  expect(planOfHash("#plan-")).toBeUndefined();
  expect(planOfHash("#other")).toBeUndefined();
});

test("a plan drawer address names its subtree and reads back", () => {
  expect(planDrawerPath("a b")).toBe("/board#open-plan-a%20b");
  expect(planDrawerOfHash("#open-plan-a%20b")).toBe("a b");
  expect(planDrawerOfHash("#open-plan-")).toBeUndefined();
  expect(planDrawerOfHash("#open-plan-%E0%A4%A")).toBeUndefined();
  expect(planDrawerOfHash("#plan-a")).toBeUndefined();
});
