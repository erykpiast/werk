// The hero box of the open card, drawn by the shared component. See #ui-card-hero and #ui-marks.
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Hero } from "../../client/cards/hero";
import type { MapState, Node } from "../map/fold";
import { ancestors } from "../map/tree";
import { actionsElement } from "./actions";
import { countsElement } from "./counts";
import { markedLine, renderBodyDiff } from "./diff";
import { boxOf, iconOf, lookOf } from "./look";
import { renderLine, renderText } from "./text";

/** A line of text with a pending change drawn on it, or the plain text when none waits. */
function line(next: string | undefined, current: string): string {
  return next === undefined || next === current ? renderLine(current) : markedLine(current, next);
}

/** The body of the card: the pending operations drawn on it, or the plain text. */
function bodyHtml(map: MapState, node: Node): string {
  const ops = node.pending?.ops;
  if (ops !== undefined) return renderBodyDiff(map, ops);
  return node.body === "" ? "" : renderText(map, node.body);
}

export function heroElement(map: MapState, node: Node): ReactElement {
  const look = lookOf(map, node);
  const pending = node.pending;
  return createElement(Hero, {
    box: boxOf(node, look),
    icon: iconOf(node),
    id: node.id,
    kind: node.kind,
    status: node.status,
    stale: look.stale,
    postponed: look.postponed,
    paused: look.paused,
    proposed: look.proposed || look.pending !== undefined,
    unchallenged: look.unchallenged,
    who: look.who,
    // The heading shrinks with depth to the third level.
    depth: Math.min(ancestors(map, node.id).length, 2),
    titleHtml: line(pending?.title, node.title),
    whyHtml:
      pending?.why === undefined || pending.why === node.why
        ? renderText(map, node.why)
        : markedLine(node.why, pending.why),
    bodyHtml: bodyHtml(map, node),
    actions: actionsElement(map, node),
    runHost:
      node.kind === "card" && !node.ghost
        ? createElement("div", { "data-island": "subtree-run", "data-card": node.id })
        : undefined,
    counts: countsElement(map, node.id),
  });
}

export function renderHero(map: MapState, node: Node): string {
  return renderToStaticMarkup(heroElement(map, node));
}
