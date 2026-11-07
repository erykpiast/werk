// The rollup bar and the count line of a card page. See #ui-counts and #map-rollup.
import type { MapState } from "../map/fold";
import { type Rollup, rollup } from "../map/rollup";
import { dot, ring } from "./look";

/** The share of the bar for each part. A postponed card's width is hatched, not drawn as open. */
function bar(r: Rollup): string {
  const parts: [name: string, count: number][] = [
    ["decided", r.decided],
    ["open", r.open - r.postponed],
    ["proto", r.proto],
    ["postponed", r.postponed],
  ];
  const segments = parts
    .filter(([, count]) => count > 0)
    .map(
      ([name, count]) =>
        `<span data-seg="${name}" style="width:${((count / r.cards) * 100).toFixed(2)}%"></span>`,
    )
    .join("");
  return `<div data-part="bar" aria-hidden="true">${segments}</div>`;
}

/** The count line: scope label, total, then each non-zero number with its word. */
function line(r: Rollup): string {
  const dots: [string, number][] = [
    ["open", r.open],
    ["proto", r.proto],
    ["decided", r.decided],
  ];
  const rings: [string, number][] = [
    ["unchallenged", r.unchallenged],
    ["stale", r.stale],
    ["postponed", r.postponed + r.paused],
  ];
  const items = [
    ...dots.filter(([, n]) => n > 0).map(([word, n]) => `<span>${dot(word)}${n} ${word}</span>`),
    ...rings.filter(([, n]) => n > 0).map(([word, n]) => `<span>${ring(word)}${n} ${word}</span>`),
  ];
  return (
    `<p data-part="count"><span data-part="scope">this card and everything below it</span> ` +
    `<span>${r.cards} ${r.cards === 1 ? "card" : "cards"}</span>${items.join("")}</p>`
  );
}

/** The bar and the count line of a card, or nothing when the card has no children. */
export function renderCounts(map: MapState, id: string): string {
  const r = rollup(map, id);
  return r.cards === 0 ? "" : `<div data-part="counts">${bar(r)}${line(r)}</div>`;
}
