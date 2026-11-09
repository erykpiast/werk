import { describe, expect, test } from "bun:test";
import { acceptedBy, parseReview, reviewLines, reviewPrompt } from "./run-review";

const reply = {
  groups: [
    { theme: "Storage", cards: [{ id: "#a-1-d1", sentence: "Moved under #a.", action: "moved" }] },
  ],
};

describe("reviewPrompt", () => {
  test("lists every card with its parent and says the review accepts nothing", () => {
    const prompt = reviewPrompt([
      { id: "s-1-d1", title: "Win.", parent: "a" },
      { id: "s-2-d1", title: "Lose." },
    ]);
    expect(prompt).toContain("- #s-1-d1 — Win. (under #a)");
    expect(prompt).toContain("- #s-2-d1 — Lose.\n");
    expect(prompt).toContain("Accept nothing.");
  });
});

describe("parseReview", () => {
  test("reads groups from a reply in a code fence and drops a leading hash from an id", () => {
    const groups = parseReview(`Done.\n\`\`\`json\n${JSON.stringify(reply)}\n\`\`\``);
    expect(groups).toEqual([
      { theme: "Storage", cards: [{ id: "a-1-d1", sentence: "Moved under #a.", action: "moved" }] },
    ]);
  });

  test("a reply that holds no readable groups gives none", () => {
    expect(parseReview(undefined)).toBeUndefined();
    expect(parseReview("no json")).toBeUndefined();
    expect(parseReview("{ not json }")).toBeUndefined();
    expect(parseReview('{"groups":"x"}')).toBeUndefined();
    expect(parseReview('{"groups":[{"theme":1,"cards":[]}]}')).toBeUndefined();
    expect(
      parseReview('{"groups":[{"theme":"t","cards":[{"id":"a","sentence":"s","action":"x"}]}]}'),
    ).toBeUndefined();
  });
});

describe("reviewLines", () => {
  test("prints each theme and one line per card", () => {
    expect(reviewLines(parseReview(JSON.stringify(reply)) ?? [])).toEqual([
      "Storage:",
      "  #a-1-d1 (moved): Moved under #a.",
    ]);
  });
});

describe("acceptedBy", () => {
  const log = [
    JSON.stringify({ type: "accepted", id: "x" }),
    JSON.stringify({ type: "added", id: "y", session: "run-review-1" }),
    "not json run-review-1",
    "",
  ].join("\n");

  test("an accept without the tag, or another event with it, is no accept by the session", () => {
    expect(acceptedBy(log, "run-review-1")).toBe(false);
  });

  test("an accept that carries the session tag is one", () => {
    const tagged = `${log}\n${JSON.stringify({ type: "accepted", id: "z", session: "run-review-1" })}\n`;
    expect(acceptedBy(tagged, "run-review-1")).toBe(true);
    expect(acceptedBy(tagged, "run-review-2")).toBe(false);
  });
});
