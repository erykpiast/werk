// Sub-card and option tiles, drawn by the shared component. See #ui-subcards and #ui-marks.
// A tile is one link, so nothing inside it is a link.
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { type TileProps, TileSection } from "../../client/cards/tile";
import type { MapState, Node } from "../map/fold";
import { rollup } from "../map/rollup";
import { viewPath } from "./address";
import { boxOf, iconOf, lookOf } from "./look";
import { renderLine } from "./text";

function evidence(map: MapState, id: string): number {
  return map.links.filter((l) => l.type === "supported_by" && l.from === id).length;
}

/** What the tile component needs to draw a node. */
export function tileProps(map: MapState, node: Node): TileProps {
  const look = lookOf(map, node);
  const marks = [
    look.stale ? "stale" : "",
    look.postponed ? "postponed" : "",
    look.paused ? "paused" : "",
    look.proposed || look.pending !== undefined ? "proposed" : "",
  ].filter((m) => m !== "");
  return {
    href: viewPath(node.id),
    box: boxOf(node, look),
    icon: iconOf(node),
    id: node.id,
    titleHtml: renderLine(node.title),
    titleText: node.title,
    whyHtml: renderLine(node.why),
    below: rollup(map, node.id).cards,
    evidence: evidence(map, node.id),
    who: look.who,
    unchallenged: look.unchallenged,
    marks,
  };
}

/** Real nodes in log order, proposed ones last. */
function ordered(nodes: Node[]): Node[] {
  return [...nodes.filter((n) => !n.ghost), ...nodes.filter((n) => n.ghost)];
}

function section(
  part: string,
  heading: string,
  nodes: Node[],
  map: MapState,
): ReactElement | undefined {
  if (nodes.length === 0) return undefined;
  const proposed = nodes.filter((n) => n.ghost).length;
  const count = proposed === 0 ? `${nodes.length}` : `${nodes.length}, ${proposed} proposed`;
  return createElement(TileSection, {
    key: part,
    part,
    heading: `${heading} (${count})`,
    tiles: ordered(nodes).map((n) => tileProps(map, n)),
  });
}

/** The sub-cards of a card as tiles. */
export function subCardsElement(map: MapState, id: string): ReactElement | undefined {
  const list = [...map.nodes.values()].filter((n) => n.kind === "card" && n.parent === id);
  return section("sub-cards", "Sub-cards", list, map);
}

/** The options weighed against a card, in the same tile. */
export function optionsElement(map: MapState, id: string): ReactElement | undefined {
  const list = map.links
    .filter((l) => l.type === "alternative_to" && l.to === id)
    .map((l) => map.nodes.get(l.from))
    .filter((n): n is Node => n !== undefined && n.kind === "option");
  return section("options", "Options", list, map);
}

const html = (element: ReactElement | undefined) =>
  element === undefined ? "" : renderToStaticMarkup(element);

export const renderSubCards = (map: MapState, id: string): string => html(subCardsElement(map, id));
export const renderOptions = (map: MapState, id: string): string => html(optionsElement(map, id));
