import { expect, test } from "bun:test";
import type { Form } from "../server/chat/ask";
import { emptyPicks, letter, makePickStore, ready, setOther, toggle } from "./ask-form";

const form: Form = {
  questions: [
    { question: "One?", header: "", multi: false, options: [] },
    { question: "Many?", header: "", multi: true, options: [] },
  ],
};

test("options are lettered from A", () => {
  expect([0, 1, 2].map(letter)).toEqual(["A", "B", "C"]);
});

test("a single choice keeps one label and clears when picked again", () => {
  let picks = emptyPicks(form);
  picks = toggle(picks, form, 0, "a");
  picks = toggle(picks, form, 0, "b");
  expect(picks[0]?.labels).toEqual(["b"]);
  expect(toggle(picks, form, 0, "b")[0]?.labels).toEqual([]);
});

test("a multiple choice toggles each label", () => {
  let picks = emptyPicks(form);
  picks = toggle(picks, form, 1, "a");
  picks = toggle(picks, form, 1, "b");
  expect(picks[1]?.labels).toEqual(["a", "b"]);
  expect(toggle(picks, form, 1, "a")[1]?.labels).toEqual(["b"]);
  expect(picks[0]?.labels).toEqual([]);
});

test("a form is ready once any question has a pick or typed text", () => {
  const empty = emptyPicks(form);
  expect(ready(empty)).toBe(false);
  expect(ready(setOther(empty, 1, "  "))).toBe(false);
  expect(ready(setOther(empty, 1, "x"))).toBe(true);
  expect(ready(toggle(empty, form, 0, "a"))).toBe(true);
});

test("the store keeps picks per question until they are dropped", () => {
  const store = makePickStore();
  expect(store.get("q", form)).toEqual(emptyPicks(form));
  store.set("q", toggle(emptyPicks(form), form, 0, "a"));
  expect(store.get("q", form)[0]?.labels).toEqual(["a"]);
  store.drop("q");
  expect(store.get("q", form)).toEqual(emptyPicks(form));
});
