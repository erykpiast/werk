import { expect, test } from "bun:test";
import {
  BOARD_PATH,
  cardOfPath,
  isViewAddress,
  ticketOfPath,
  ticketPath,
  viewPath,
} from "./address";

test("the home and a card have addresses under one prefix, and the id is URL-encoded", () => {
  expect(viewPath()).toBe("/map");
  expect(viewPath("checkout")).toBe("/map/checkout");
  expect(viewPath("how-stack:opt0")).toBe("/map/how-stack%3Aopt0");
});

test("an address gives back its card id, or an empty id for the home", () => {
  expect(cardOfPath("/map")).toBe("");
  expect(cardOfPath("/map/how-stack%3Aopt0")).toBe("how-stack:opt0");
});

test("an address that is not a map-view address names no card", () => {
  for (const path of ["/", "/map/", "/mapx", "/map/a/b", "/v/board", "/map/%E0%A4%A"]) {
    expect(cardOfPath(path)).toBeUndefined();
  }
});

test("the server answers the bare address and the map views, and nothing else", () => {
  expect(isViewAddress("/")).toBe(true);
  expect(isViewAddress("/map")).toBe(true);
  expect(isViewAddress("/map/checkout")).toBe(true);
  expect(isViewAddress("/v/board")).toBe(false);
  expect(isViewAddress("/nope")).toBe(false);
});

test("the board has one address of its own, and it names no card", () => {
  expect(BOARD_PATH).toBe("/board");
  expect(isViewAddress("/board")).toBe(true);
  expect(isViewAddress("/board/x%2F1")).toBe(true);
  expect(isViewAddress("/board/board.tsx")).toBe(false);
  expect(isViewAddress("/board/a/b")).toBe(false);
  expect(cardOfPath("/board")).toBeUndefined();
});

test("a ticket view address holds the URL-encoded ticket id under the board address", () => {
  expect(ticketPath("fx/6")).toBe("/board/fx%2F6");
  expect(ticketOfPath("/board/fx%2F6")).toBe("fx/6");
  expect(ticketOfPath("/board")).toBeUndefined();
  expect(ticketOfPath("/board/")).toBeUndefined();
  expect(ticketOfPath("/board/fx/6")).toBeUndefined();
  expect(ticketOfPath("/board/%E0")).toBeUndefined();
  expect(ticketOfPath("/board/drawer.tsx")).toBeUndefined();
});
