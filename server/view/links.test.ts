import { describe, expect, test } from "bun:test";
import { applyAll, buildMap, decidedCard, dependsOn, reopen } from "../../test/map-build";
import { renderCard } from "./card-html";

/** The neighbour worked example: I refines app and depends on S, "Counts seats". */
function example() {
  return buildMap([
    ...decidedCard("app"),
    ...decidedCard("s"),
    ...decidedCard("i", "app"),
    dependsOn("i", "s", "Counts seats"),
  ]);
}

describe("neighbour lists", () => {
  test("the page of I shows Refines app and Depends on S with the reason on the link", () => {
    const html = renderCard(example(), "i") as string;
    expect(html).toContain(">Refines</h2>");
    expect(html).toContain('href="/map/app"');
    expect(html).toContain(">Depends on</h2>");
    expect(html).toMatch(/data-part="reason"[^>]*>Counts seats/);
    expect(html).toContain("Counts seats");
    expect(renderCard(example(), "s")).toContain(">Depend on this card</h2>");
  });

  test("an empty list is left out, so no evidence means no Evidence heading", () => {
    const html = renderCard(example(), "i") as string;
    expect(html).not.toContain("Evidence");
    expect(html).not.toContain("Cited by");
    expect(html).not.toContain("Alternative to");
    expect(html).not.toContain("Marks");
  });

  test("a link of a ghost carries a pending mark", () => {
    const map = example();
    applyAll(map, [
      { type: "added", id: "g", kind: "card", title: "G", why: "w", parent: "app" },
      dependsOn("g", "s", "g takes s"),
    ]);
    const html = renderCard(map, "g") as string;
    expect(html).toContain('data-part="pending"');
    expect(html).toContain("data-held");
  });

  test("a stale card shows the trace and the target's reopen", () => {
    const map = example();
    applyAll(map, [reopen("s", "invalidated", "Charging moves to usage.", "2026-10-10")]);
    const html = renderCard(map, "i") as string;
    expect(html).toContain("STALE from #s, invalidated, 2026-10-10");
    expect(html).toContain("Charging moves to usage.");
    expect(html).toContain("i -&gt; s: Counts seats");
    expect(html).toContain("reopened as invalidated, 2026-10-10");
  });

  test("a paused card shows the paused trace with the cards between", () => {
    const map = buildMap([
      ...decidedCard("p"),
      ...decidedCard("m"),
      dependsOn("m", "p", "m takes p"),
      ...decidedCard("q"),
      dependsOn("q", "m", "q takes m"),
    ]);
    applyAll(map, [reopen("p", "postponed", "later", "2026-10-10")]);
    const html = renderCard(map, "q") as string;
    expect(html).toContain("PAUSED from #p, postponed, 2026-10-10");
    expect(html).toContain("via m (nearest to p first)");
    expect(html).toContain("last hop: depends_on");
  });
});

describe("notes", () => {
  test("a note renders with live references and a marker shows where an id begins again", () => {
    const map = example();
    map.notes.push({ seq: 1, id: "i", by: "agent", text: "see #s now" });
    map.markers.push({ id: "i", seq: 2 });
    map.notes.push({ seq: 3, id: "i", by: "person", text: "later" });
    const html = renderCard(map, "i") as string;
    expect(html).toContain(">Notes</h2>");
    expect(html).toContain('href="/map/s"');
    expect(html).toContain('data-part="marker"');
    expect(html).toContain("data-earlier");
    expect(renderCard(map, "s")).not.toContain("Notes");
  });
});

describe("a pending link reason", () => {
  test("shows the old reason struck and the new one marked on the depends_on row", () => {
    const map = example();
    (map.nodes.get("i") as { pending?: unknown }).pending = {
      links: { s: "Counts seats and plans" },
    };
    const html = renderCard(map, "i") as string;
    expect(html).toContain("data-pending-reason");
    expect(html).toContain(
      '<del data-change="removed" class="text-mark-removal line-through">Counts seats</del>',
    );
    expect(html).toContain(
      '<ins data-change="added" class="bg-mark-proposed-bg no-underline">Counts seats and plans</ins>',
    );
  });
});
