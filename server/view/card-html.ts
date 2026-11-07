// The server-rendered HTML of the map views. See #ui-card-page, #ui-home and #how-stack-islands.
// A view is a fragment for the view slot: no script, so it never hydrates.
import type { MapState, Node } from "../map/fold";
import { rollup } from "../map/rollup";
import { viewPath } from "./address";
import { escapeHtml } from "./html";

const link = (id: string, text: string) =>
  `<a href="${escapeHtml(viewPath(id))}">${escapeHtml(text)}</a>`;

function children(map: MapState, id: string): Node[] {
  return [...map.nodes.values()].filter(
    (node) => node.kind === "card" && !node.ghost && node.parent === id,
  );
}

function subCards(map: MapState, id: string): string {
  const list = children(map, id);
  if (list.length === 0) return "";
  const items = list.map((node) => `<li>${link(node.id, node.title)}</li>`).join("");
  return `<section data-part="sub-cards"><h2>Sub-cards (${list.length})</h2><ul>${items}</ul></section>`;
}

/** The page of one card, or undefined when the map holds no node with that id. */
export function renderCard(map: MapState, id: string): string | undefined {
  const node = map.nodes.get(id);
  if (!node) return undefined;
  const up =
    node.parent === undefined
      ? ""
      : `<p data-part="parent">Up: ${link(node.parent, map.nodes.get(node.parent)?.title ?? node.parent)}</p>`;
  const body = node.body === "" ? "" : `<div data-part="body">${escapeHtml(node.body)}</div>`;
  return (
    `<article data-view="card" data-card="${escapeHtml(node.id)}">` +
    up +
    `<h1>${escapeHtml(node.title)}</h1>` +
    `<p data-part="why">${escapeHtml(node.why)}</p>` +
    body +
    subCards(map, node.id) +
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
    `<p data-part="why">${escapeHtml(node.why)}</p>` +
    `<p data-part="count">${cards} ${cards === 1 ? "card" : "cards"}</p>` +
    (list.length === 0 ? "" : `<ul>${items}</ul>`) +
    "</section>"
  );
}

/** The home: the requirements and the build rules in two columns. */
export function renderHome(map: MapState): string {
  return `<div data-view="home">${column(map, "what")}${column(map, "how")}</div>`;
}
