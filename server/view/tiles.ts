// Sub-card and option tiles. See #ui-subcards and #ui-marks.
// A tile is one link, so nothing inside it is a link.
import type { MapState, Node } from "../map/fold";
import { rollup } from "../map/rollup";
import { viewPath } from "./address";
import { escapeHtml } from "./html";
import { lookAttrs, lookOf, whoLabel } from "./look";
import { renderLine } from "./text";

function evidence(map: MapState, id: string): number {
  return map.links.filter((l) => l.type === "supported_by" && l.from === id).length;
}

function tile(map: MapState, node: Node): string {
  const look = lookOf(map, node);
  const below = rollup(map, node.id).cards;
  const marks = [
    look.stale ? "stale" : "",
    look.postponed ? "postponed" : "",
    look.paused ? "paused" : "",
    look.proposed || look.pending !== undefined ? "proposed" : "",
  ].filter((m) => m !== "");
  return (
    `<a class="tile" href="${escapeHtml(viewPath(node.id))}" ${lookAttrs(node, look)}>` +
    `<span data-part="tile-title">${renderLine(node.title)}</span>` +
    `<span data-part="tile-why">${renderLine(node.why)}</span>` +
    `<span data-part="tile-meta"><span data-part="id">${escapeHtml(node.id)}</span>` +
    `<span data-part="below">${below} below</span>` +
    `<span data-part="evidence">${evidence(map, node.id)} evidence</span>` +
    whoLabel(look) +
    marks.map((m) => `<span data-part="mark">${m}</span>`).join("") +
    "</span></a>"
  );
}

/** Real nodes in log order, proposed ones last. */
function ordered(nodes: Node[]): Node[] {
  return [...nodes.filter((n) => !n.ghost), ...nodes.filter((n) => n.ghost)];
}

function section(part: string, heading: string, nodes: Node[], map: MapState): string {
  if (nodes.length === 0) return "";
  return (
    `<section data-part="${part}"><h2>${heading} (${nodes.length}${proposedNote(nodes)})</h2>` +
    `<div data-part="tiles">${ordered(nodes)
      .map((n) => tile(map, n))
      .join("")}</div></section>`
  );
}

function proposedNote(nodes: Node[]): string {
  const proposed = nodes.filter((n) => n.ghost).length;
  return proposed === 0 ? "" : `, ${proposed} proposed`;
}

/** The sub-cards of a card as tiles. */
export function renderSubCards(map: MapState, id: string): string {
  const list = [...map.nodes.values()].filter((n) => n.kind === "card" && n.parent === id);
  return section("sub-cards", "Sub-cards", list, map);
}

/** The options weighed against a card, in the same tile. */
export function renderOptions(map: MapState, id: string): string {
  const list = map.links
    .filter((l) => l.type === "alternative_to" && l.to === id)
    .map((l) => map.nodes.get(l.from))
    .filter((n): n is Node => n !== undefined && n.kind === "option");
  return section("options", "Options", list, map);
}
