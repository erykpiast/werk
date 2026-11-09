import { expect, test } from "bun:test";
import { BOARD_PATH, cardOfPath, isViewAddress, viewPath } from "./address";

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
  expect(isViewAddress("/board/x")).toBe(false);
  expect(cardOfPath("/board")).toBeUndefined();
});
