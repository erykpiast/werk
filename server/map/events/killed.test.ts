import { describe, expect, test } from "bun:test";
import { type Event, emptyMap, type MapState } from "../fold";
import { added } from "./added";
import { killed } from "./killed";
import { linked } from "./linked";
import { rootAdded } from "./root-added";

function base(): MapState {
  const map = emptyMap();
  rootAdded.apply(map, { type: "root_added", id: "what", title: "W", why: "w" });
  added.apply(map, { type: "added", id: "x", kind: "card", title: "X", why: "", parent: "what" });
  added.apply(map, { type: "added", id: "o", kind: "option", title: "O", why: "" });
  return map;
}

const kill = (extra: Record<string, unknown>): Event => ({
  type: "killed",
  id: "x",
  form: "revisit",
  ...extra,
});

describe("killed", () => {
  test("each form is refused without its words, and the refusal names the flags", () => {
    const map = base();
    expect(killed.check(map, kill({ id: "" }))).toContain("card id");
    expect(killed.check(map, kill({ id: "zz" }))).toContain("unknown");
    expect(killed.check(map, kill({ id: "o" }))).toContain("not a card");
    expect(killed.check(map, kill({ form: "other" }))).toContain("one of");
    const metric = killed.check(map, kill({ form: "metric", source: "s" }));
    expect(metric).toContain("--metric, --threshold, --window, --min-sample");
    expect(killed.check(map, kill({ form: "manual" }))).toContain("--text");
    expect(killed.check(map, kill({ form: "no-metric", text: "t" }))).toContain("--reason");
    expect(killed.check(map, kill({ form: "no-metric", text: "t", reason: "odd" }))).toContain(
      "reason is one of",
    );
    expect(killed.check(map, kill({ form: "no-metric", text: "t", reason: "slow" }))).toContain(
      "--review-date",
    );
    expect(killed.check(map, kill({ form: "manual", text: " " }))).toContain("--text");
  });

  test("a complete criterion folds in order, with its words and fallback", () => {
    const map = base();
    const metric = kill({
      form: "metric",
      source: "s",
      metric: "m",
      threshold: "5",
      window: "7d",
      min_sample: "30",
    });
    expect(killed.check(map, metric)).toBeUndefined();
    killed.apply(map, metric);
    expect(killed.check(map, kill({ fallback: "o" }))).toContain("fallback");
    expect(killed.check(map, kill({ fallback: 3 }))).toContain("fallback");
    linked.apply(map, { type: "linked", from: "o", to: "x", link: "alternative_to" });
    const manual = kill({ form: "manual", text: "try", fallback: "o" });
    expect(killed.check(map, manual)).toBeUndefined();
    killed.apply(map, manual);
    killed.apply(
      map,
      kill({ form: "no-metric", text: "t", reason: "slow", review_date: "2027-01-01" }),
    );
    killed.apply(map, kill({ id: "zz" }));
    const list = map.nodes.get("x")?.kill ?? [];
    expect(list.map((c) => c.form)).toEqual(["metric", "manual", "no-metric"]);
    expect(list[0]?.words).toEqual({
      source: "s",
      metric: "m",
      threshold: "5",
      window: "7d",
      minSample: "30",
    });
    expect(list[1]?.fallback).toBe("o");
    expect(list[2]?.words.reviewDate).toBe("2027-01-01");
    expect(list[0]?.state).toBe("unmonitored");
  });
});
