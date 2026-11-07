// The server-rendered HTML of the map views. See #ui-card-page, #ui-home and #how-stack-islands.
// A view is a fragment for the view slot: no script, so it never hydrates.
import type { MapState, Node } from "../map/fold";
import { rollup } from "../map/rollup";
import { viewPath } from "./address";
import { renderHero } from "./hero";
import { escapeHtml } from "./html";
import { renderKill } from "./kill";
import { renderLinks } from "./links";
import { renderNotes } from "./notes";
import { renderLine } from "./text";
import { renderOptions, renderSubCards } from "./tiles";

const link = (id: string, text: string) =>
  `<a href="${escapeHtml(viewPath(id))}">${renderLine(text)}</a>`;

function children(map: MapState, id: string): Node[] {
  return [...map.nodes.values()].filter(
    (node) => node.kind === "card" && !node.ghost && node.parent === id,
  );
}

/** The page of one card, or undefined when the map holds no node with that id. */
export function renderCard(map: MapState, id: string): string | undefined {
  const node = map.nodes.get(id);
  if (!node) return undefined;
  const up =
    node.parent === undefined
      ? ""
      : `<p data-part="parent">Up: ${link(node.parent, map.nodes.get(node.parent)?.title ?? node.parent)}</p>`;
  return (
    `<article data-view="card" data-card="${escapeHtml(node.id)}">` +
    up +
    renderHero(map, node) +
    renderKill(map, node) +
    renderSubCards(map, node.id) +
    renderOptions(map, node.id) +
    renderLinks(map, node) +
    renderNotes(map, node.id) +
    "</article>"
  );
}

/** The page that says the map holds no card with the id. */
export function renderNotFound(id: string): string {
  return (
    `<article data-view="not-found"><h1>Card not found</h1>` +
    `<p>The map holds no card <code>${escapeHtml(id)}</code>.</p>` +
    `<p><a href="${escapeHtml(viewPath())}">Back to the home</a></p></article>`
  );
}

function column(map: MapState, id: string): string {
  const node = map.nodes.get(id);
  if (!node)
    return `<section data-root="${id}"><p data-part="empty">No ${id} card yet.</p></section>`;
  const { cards } = rollup(map, id);
  const list = children(map, id);
  const items = list.map((child) => `<li>${link(child.id, child.title)}</li>`).join("");
  return (
    `<section data-root="${id}">` +
    `<h2>${link(node.id, node.title)}</h2>` +
    `<div data-part="why">${renderLine(node.why)}</div>` +
    `<p data-part="count">${cards} ${cards === 1 ? "card" : "cards"}</p>` +
    (list.length === 0 ? "" : `<ul>${items}</ul>`) +
    "</section>"
  );
}

/** The home: the requirements and the build rules in two columns. */
export function renderHome(map: MapState): string {
  return `<div data-view="home">${column(map, "what")}${column(map, "how")}</div>`;
}
