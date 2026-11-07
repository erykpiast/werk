import { expect, test } from "bun:test";
import { cardOfPath, isViewAddress, viewPath } from "./address";

test("the home and a card have addresses under one prefix, and the id is URL-encoded", () => {
  expect(viewPath()).toBe("/v/map");
  expect(viewPath("checkout")).toBe("/v/map/checkout");
  expect(viewPath("how-stack:opt0")).toBe("/v/map/how-stack%3Aopt0");
});

test("an address gives back its card id, or an empty id for the home", () => {
  expect(cardOfPath("/v/map")).toBe("");
  expect(cardOfPath("/v/map/how-stack%3Aopt0")).toBe("how-stack:opt0");
});

test("an address that is not a map-view address names no card", () => {
  for (const path of ["/", "/v/map/", "/v/mapx", "/v/map/a/b", "/v/board", "/v/map/%E0%A4%A"]) {
    expect(cardOfPath(path)).toBeUndefined();
  }
});

test("the server answers the bare address and the map views, and nothing else", () => {
  expect(isViewAddress("/")).toBe(true);
  expect(isViewAddress("/v/map")).toBe(true);
  expect(isViewAddress("/v/map/checkout")).toBe(true);
  expect(isViewAddress("/v/board")).toBe(false);
  expect(isViewAddress("/nope")).toBe(false);
});
