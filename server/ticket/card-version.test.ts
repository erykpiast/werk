import { beforeEach, describe, expect, test } from "bun:test";
import { buildMap, decidedCard, dependsOn, openCard, reopen } from "../../test/map-build";
import { edited } from "../map/events/edited";
import { noted } from "../map/events/noted";
import { removed } from "../map/events/removed";
import { restored } from "../map/events/restored";
import { retitled } from "../map/events/retitled";
import { registerEventType } from "../map/fold";
import { cardVersions, versionOf } from "./card-version";

beforeEach(() => {
  buildMap();
  for (const type of [edited, noted, removed, restored, retitled]) registerEventType(type);
});

const log = (...events: object[]) =>
  [{ type: "root_added", id: "what", title: "W", why: "w" }, ...events]
    .map((e) => JSON.stringify(e))
    .join("\n");

describe("cardVersions", () => {
  test("a card is at the line of its latest change that counts, and 0 when the log has none", () => {
    const v = cardVersions(log(...openCard("a")));
    expect(versionOf(v, "a")).toBe(3);
    expect(versionOf(v, "never")).toBe(0);
  });

  test("a note does not change the version, and a retitle, an edit and a removal do", () => {
    const base = [...openCard("a")];
    const at = (extra: object[]) => versionOf(cardVersions(log(...base, ...extra)), "a");
    expect(at([{ type: "noted", id: "a", by: "person", text: "hi" }])).toBe(3);
    expect(at([{ type: "retitled", id: "a", title: "New" }])).toBe(4);
    expect(at([{ type: "edited", id: "a", why: "other" }])).toBe(4);
    expect(at([{ type: "removed", id: "a" }])).toBe(4);
    expect(
      at([
        { type: "removed", id: "a" },
        { type: "restored", id: "a" },
      ]),
    ).toBe(5);
  });

  test("a depends_on edge added or removed changes the version of the card it leaves", () => {
    const base = [...openCard("a"), ...openCard("b")];
    const added = cardVersions(log(...base, dependsOn("a", "b")));
    expect(versionOf(added, "a")).toBe(6);
    expect(versionOf(added, "b")).toBe(5);
    const gone = cardVersions(
      log(...base, dependsOn("a", "b"), {
        type: "unlinked",
        from: "a",
        to: "b",
        link: "depends_on",
      }),
    );
    expect(versionOf(gone, "a")).toBe(7);
  });

  test("a stale mark and a status change count, and a line the fold refuses does not", () => {
    const events = [...decidedCard("a"), ...decidedCard("b"), dependsOn("b", "a")];
    const decided = cardVersions(log(...events));
    expect(versionOf(decided, "b")).toBe(events.length + 1);
    const reopened = cardVersions(
      `${log(...events, reopen("a"))}\nnot json\n${JSON.stringify({ type: "retitled", id: "zz", title: "x" })}`,
    );
    const line = events.length + 2;
    expect(versionOf(reopened, "a")).toBe(line);
    expect(versionOf(reopened, "b")).toBe(line);
  });
});
