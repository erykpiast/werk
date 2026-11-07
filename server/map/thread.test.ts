import { describe, expect, test } from "bun:test";
import { emptyMap, type Note } from "./fold";
import { aboutEarlierWords, threadOf } from "./thread";

describe("thread", () => {
  test("a note before a marker of its id is about earlier words; a note after is not", () => {
    const map = emptyMap();
    map.notes.push({ seq: 2, id: "x", by: "person", text: "n1" });
    map.markers.push({ seq: 4, id: "x" });
    map.notes.push({ seq: 5, id: "x", by: "person", text: "n2" });
    map.notes.push({ seq: 1, id: "y", by: "agent", text: "other" });
    const [n1, n2, other] = map.notes as [Note, Note, Note];
    expect(aboutEarlierWords(map, n1)).toBe(true);
    expect(aboutEarlierWords(map, n2)).toBe(false);
    expect(aboutEarlierWords(map, other)).toBe(false);
    expect(threadOf(map, "x").map((i) => i.kind)).toEqual(["note", "marker", "note"]);
  });
});
