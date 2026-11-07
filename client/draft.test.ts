import { expect, test } from "bun:test";
import { draftKey, stashDraft, takeDraft } from "./draft";

function store() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

test("a stashed draft comes back once, per project", () => {
  const s = store();
  stashDraft(s, "shop", "half a thought");
  expect(takeDraft(s, "other")).toBe("");
  expect(takeDraft(s, "shop")).toBe("half a thought");
  expect(s.map.has(draftKey("shop"))).toBe(false);
  expect(takeDraft(s, "shop")).toBe("");
});

test("an empty draft clears the stash", () => {
  const s = store();
  stashDraft(s, "shop", "x");
  stashDraft(s, "shop", "");
  expect(s.map.size).toBe(0);
});
