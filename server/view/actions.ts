// The card actions island of the hero corner. See #ui-accept-btn, #ui-remove-btn and #how-stack-islands.
// The server only says what the card allows; the client island draws the buttons and sends the writes.
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActionsHost } from "../../client/cards/hero";
import type { MapState, Node } from "../map/fold";

/** The cards below a card by refines links, the card first. */
function subtree(map: MapState, id: string): string[] {
  const found = [id];
  for (let i = 0; i < found.length; i++) {
    for (const node of map.nodes.values()) {
      if (node.parent === found[i] && !found.includes(node.id)) found.push(node.id);
    }
  }
  return found;
}

/** The ✓ a node offers: a ghost, a pending change of words, or a pending removal. */
function acceptKind(node: Node): string | undefined {
  if (node.ghost) return "ghost";
  if (node.pending === undefined) return undefined;
  return node.pending.removal === undefined ? "change" : "removal";
}

/** Whether the person's ✕ may name the node: a real card but the top card, or a real option. */
function removable(node: Node): boolean {
  if (node.ghost) return false;
  if (node.kind === "option") return true;
  return node.kind === "card" && node.id !== "what";
}

/** The island's host element, or undefined when the node offers no action. */
export function actionsElement(map: MapState, node: Node): ReactElement | undefined {
  const accept = acceptKind(node);
  const remove = removable(node);
  if (accept === undefined && !remove) return undefined;
  const attrs: Record<string, string> = { "data-island": "card-actions", "data-card": node.id };
  if (accept !== undefined) attrs["data-accept"] = accept;
  if (remove) {
    const below = node.kind === "card" ? subtree(map, node.id) : [node.id];
    const parent = node.kind === "card" ? node.parent : undefined;
    attrs["data-remove"] = node.kind;
    attrs["data-children"] = String(
      [...map.nodes.values()].filter((n) => node.kind === "card" && n.parent === node.id).length,
    );
    attrs["data-subtree"] = String(below.length);
    if (parent !== undefined) {
      attrs["data-parent"] = parent;
      attrs["data-parent-title"] = map.nodes.get(parent)?.title ?? parent;
    }
  }
  return createElement(ActionsHost, { attrs });
}

/** The island's host as HTML, or an empty string when the node offers no action. */
export function renderActions(map: MapState, node: Node): string {
  const element = actionsElement(map, node);
  return element === undefined ? "" : renderToStaticMarkup(element);
}
