import { describe, expect, test } from "bun:test";
import {
  applyRewrite,
  authorPrompt,
  parseAuthored,
  parseRewrite,
  rewritePrompt,
  type StepsFile,
  staleSteps,
} from "./steps";

const card = { id: "a", title: "Thing", why: "because", body: "the body", rejected: [] };
const file: StepsFile = {
  ticket: "app/1",
  steps: [
    { id: "s1", text: "Given x", cards: { a: 3 } },
    { id: "s2", text: "Given y", cards: { b: 5 } },
  ],
};
const versions = (id: string) => ({ a: 7, b: 5 })[id as "a" | "b"] ?? 0;

describe("steps", () => {
  test("the prompts hold the cards and the rules, and the author prompt holds the ticket", () => {
    const prompt = authorPrompt({
      ticketText: "TICKET TEXT",
      cards: [card],
      decidedCards: [{ id: "z", title: "Zed" }],
    });
    for (const part of ["TICKET TEXT", "#a — Thing", "the body", "#z — Zed", "near miss"])
      expect(prompt).toContain(part);
    expect(rewritePrompt({ step: file.steps[0] as never, cards: [card] })).toContain("Given x");
  });

  test("an author reply binds each step to the current versions of its cited source cards", () => {
    const reply =
      '```json\n{"steps":[{"text":"Given a","cards":["a","nope"]},{"text":" "},{"text":"Given b"}]}\n```';
    expect(parseAuthored(reply, { a: 4, b: 9 })).toEqual([
      { id: "s1", text: "Given a", cards: { a: 4 } },
      { id: "s2", text: "Given b", cards: { a: 4, b: 9 } },
    ]);
    expect(parseAuthored("not json", { a: 1 })).toEqual([]);
    expect(parseAuthored(undefined, { a: 1 })).toEqual([]);
    expect(parseAuthored('{"steps":3}', { a: 1 })).toEqual([]);
  });

  test("a rewrite reply is a text, a drop, or nothing usable", () => {
    expect(parseRewrite('{"text":" Given z "}')).toEqual({ text: "Given z" });
    expect(parseRewrite('{"drop":true}')).toBe("drop");
    expect(parseRewrite('{"text":""}')).toBeUndefined();
    expect(parseRewrite("[1]")).toBeUndefined();
  });

  test("only a step with a source card of another version is stale", () => {
    expect(staleSteps(file, versions).map((s) => s.id)).toEqual(["s1"]);
  });

  test("an answer rewrites, drops, or marks the step not run", () => {
    const [s1] = file.steps as [(typeof file.steps)[0]];
    const rewritten = applyRewrite(file, s1, { text: "Given new" }, versions);
    expect(rewritten.steps[0]).toEqual({ id: "s1", text: "Given new", cards: { a: 7 } });
    expect(applyRewrite(file, s1, "drop", versions).steps.map((s) => s.id)).toEqual(["s2"]);
    const none = applyRewrite(file, s1, undefined, versions);
    expect(none.steps[0]?.notRun).toContain("step author");
    expect(none.steps[0]?.cards).toEqual({ a: 3 });
    const again = applyRewrite(none, none.steps[0] as never, { text: "ok" }, versions);
    expect(again.steps[0]?.notRun).toBeUndefined();
  });
});
