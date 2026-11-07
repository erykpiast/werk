// The hero box of the open card. See #ui-card-hero and #ui-marks.
import type { MapState, Node } from "../map/fold";
import { ancestors } from "../map/tree";
import { renderCounts } from "./counts";
import { escapeHtml } from "./html";
import { lookAttrs, lookOf, whoLabel } from "./look";
import { renderLine, renderText } from "./text";

const WAITS = "The work waits; the content still holds.";

const tag = (name: string, text: string, title?: string) =>
  `<span data-tag="${name}"${title === undefined ? "" : ` title="${escapeHtml(title)}"`}>${text}</span>`;

export function renderHero(map: MapState, node: Node): string {
  const look = lookOf(map, node);
  // The heading shrinks with depth to the third level.
  const depth = Math.min(ancestors(map, node.id).length, 2);
  const tags = [
    `<button type="button" data-tag="id" data-copy="${escapeHtml(node.id)}" title="Copy the id">${escapeHtml(node.id)}</button>`,
    tag("kind", node.kind),
    tag("status", escapeHtml(node.status)),
    look.stale ? tag("stale", "stale") : "",
    look.postponed ? tag("postponed", "postponed", WAITS) : "",
    look.paused ? tag("paused", "paused", WAITS) : "",
    look.proposed ? tag("proposed", "proposed") : "",
    look.unchallenged ? tag("unchallenged", "no option weighed") : "",
    whoLabel(look),
  ].join("");
  return (
    `<header data-part="hero" ${lookAttrs(node, look)}>` +
    `<div data-part="tags">${tags}</div>` +
    `<h1 data-depth="${depth}">${renderLine(node.title)}</h1>` +
    `<div data-part="why">${renderText(map, node.why)}</div>` +
    (node.body === "" ? "" : `<div data-part="body">${renderText(map, node.body)}</div>`) +
    renderCounts(map, node.id) +
    "</header>"
  );
}
