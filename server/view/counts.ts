// The rollup bar and the count line of a card page, drawn by the shared component.
// See #ui-counts and #map-rollup.
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { type CountItem, Counts, type Segment } from "../../client/cards/count-line";
import type { MapState } from "../map/fold";
import { type Rollup, rollup } from "../map/rollup";

/** The share of the bar for each part. A postponed card's width is hatched, not drawn as open. */
function segments(r: Rollup): Segment[] {
  const parts: [name: string, count: number][] = [
    ["decided", r.decided],
    ["open", r.open - r.postponed],
    ["proto", r.proto],
    ["postponed", r.postponed],
  ];
  return parts
    .filter(([, count]) => count > 0)
    .map(([name, count]) => ({ name, width: (count / r.cards) * 100 }));
}

/** Each non-zero number: the dots for status first, then the rings for marks. */
function items(r: Rollup): CountItem[] {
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
  return [
    ...dots.map(([name, count]) => ({ shape: "dot" as const, name, count })),
    ...rings.map(([name, count]) => ({ shape: "ring" as const, name, count })),
  ].filter((item) => item.count > 0);
}

/** The counts of a card, or undefined when the card has no children. */
export function countsElement(map: MapState, id: string): ReactElement | undefined {
  const r = rollup(map, id);
  if (r.cards === 0) return undefined;
  return createElement(Counts, { segments: segments(r), total: r.cards, items: items(r) });
}

/** The bar and the count line as HTML, or nothing when the card has no children. */
export function renderCounts(map: MapState, id: string): string {
  const element = countsElement(map, id);
  return element === undefined ? "" : renderToStaticMarkup(element);
}
