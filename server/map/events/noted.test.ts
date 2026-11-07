import { describe, expect, test } from "bun:test";
import { emptyMap } from "../fold";
import { noted } from "./noted";
import { rootAdded } from "./root-added";

describe("noted", () => {
  test("checks the card, the speaker and the text; apply keeps the log line", () => {
    const map = emptyMap();
    rootAdded.apply(map, { type: "root_added", id: "what", title: "W", why: "w" });
    const ev = { type: "noted", id: "what", by: "agent", text: "t" };
    expect(noted.check(map, ev)).toBeUndefined();
    expect(noted.check(map, { ...ev, id: "x" })).toContain("unknown node");
    expect(noted.check(map, { ...ev, by: "bot" })).toContain("agent or person");
    expect(noted.check(map, { ...ev, text: " " })).toContain("text");
    expect(noted.check(map, { ...ev, id: "" })).toContain("id");
    noted.apply(map, ev, 7);
    expect(map.notes).toEqual([{ seq: 7, id: "what", by: "agent", text: "t" }]);
  });
});
