import { expect, test } from "bun:test";
import { HOME, type Place } from "./place";
import { makeViewReader, type Read } from "./view-reader";

const card = (id: string): Place => ({ kind: "card", id });

function deferred() {
  let resolve: (read: Read) => void = () => {};
  const promise = new Promise<Read>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test("a read that ends late does not land when a newer read started", async () => {
  const waits = new Map([
    ["a", deferred()],
    ["b", deferred()],
  ]);
  const landed: string[] = [];
  const reader = makeViewReader({
    load: (place) =>
      (waits.get(place.kind === "card" ? place.id : "") as ReturnType<typeof deferred>).promise,
    land: (_place, read) => landed.push(read.html),
  });
  const first = reader.read(card("a"));
  const second = reader.read(card("b"));
  waits.get("b")?.resolve({ status: "ok", html: "B" });
  await second;
  waits.get("a")?.resolve({ status: "ok", html: "A" });
  await first;
  expect(landed).toEqual(["B"]);
});

test("a read that is the newest lands with its place", async () => {
  const landed: [string, string][] = [];
  const reader = makeViewReader({
    load: async (place) => ({ status: "ok", html: place.kind }),
    land: (place, read) => landed.push([place.kind, read.html]),
  });
  await reader.read(HOME);
  expect(landed).toEqual([["home", "home"]]);
});

test("a failed read leaves the view as drawn", async () => {
  const landed: Read[] = [];
  const reader = makeViewReader({
    load: async () => {
      throw new Error("server away");
    },
    land: (_place, read) => landed.push(read),
  });
  await reader.read(HOME);
  expect(landed).toEqual([]);
});
