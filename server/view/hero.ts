// The hero box of the open card. See #ui-card-hero and #ui-marks.
import type { MapState, Node } from "../map/fold";
import { ancestors } from "../map/tree";
import { renderActions } from "./actions";
import { renderCounts } from "./counts";
import { markedLine, renderBodyDiff } from "./diff";
import { escapeHtml } from "./html";
import { lookAttrs, lookOf, whoLabel } from "./look";
import { renderLine, renderText } from "./text";

const WAITS = "The work waits; the content still holds.";

const tag = (name: string, text: string, title?: string) =>
  `<span data-tag="${name}"${title === undefined ? "" : ` title="${escapeHtml(title)}"`}>${text}</span>`;

/** A line of text with a pending change drawn on it, or the plain text when none waits. */
function line(next: string | undefined, current: string): string {
  return next === undefined || next === current ? renderLine(current) : markedLine(current, next);
}

/** The body of the card: the pending operations drawn on it, or the plain text. */
function bodyHtml(map: MapState, node: Node): string {
  const ops = node.pending?.ops;
  if (ops !== undefined) return `<div data-part="body">${renderBodyDiff(map, ops)}</div>`;
  return node.body === "" ? "" : `<div data-part="body">${renderText(map, node.body)}</div>`;
}

export function renderHero(map: MapState, node: Node): string {
  const look = lookOf(map, node);
  const pending = node.pending;
  // The heading shrinks with depth to the third level.
  const depth = Math.min(ancestors(map, node.id).length, 2);
  const tags = [
    `<button type="button" data-tag="id" data-copy="${escapeHtml(node.id)}" title="Copy the id">${escapeHtml(node.id)}</button>`,
    tag("kind", node.kind),
    tag("status", escapeHtml(node.status)),
    look.stale ? tag("stale", "stale") : "",
    look.postponed ? tag("postponed", "postponed", WAITS) : "",
    look.paused ? tag("paused", "paused", WAITS) : "",
    look.proposed || look.pending !== undefined ? tag("proposed", "proposed") : "",
    look.unchallenged ? tag("unchallenged", "no option weighed") : "",
    whoLabel(look),
  ].join("");
  return (
    `<header data-part="hero" ${lookAttrs(node, look)}>` +
    renderActions(map, node) +
    `<div data-part="tags">${tags}</div>` +
    `<h1 data-depth="${depth}">${line(pending?.title, node.title)}</h1>` +
    `<div data-part="why">${
      pending?.why === undefined || pending.why === node.why
        ? renderText(map, node.why)
        : markedLine(node.why, pending.why)
    }</div>` +
    bodyHtml(map, node) +
    renderCounts(map, node.id) +
    "</header>"
  );
}
