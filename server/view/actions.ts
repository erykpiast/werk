// The card actions island of the hero corner. See #ui-accept-btn, #ui-remove-btn and #how-stack-islands.
// The server only says what the card allows; the client island draws the buttons and sends the writes.
import type { MapState, Node } from "../map/fold";
import { escapeHtml } from "./html";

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

/** The island's host element, or an empty string when the node offers no action. */
export function renderActions(map: MapState, node: Node): string {
  const accept = acceptKind(node);
  const remove = removable(node);
  if (accept === undefined && !remove) return "";
  const attrs = [`data-island="card-actions"`, `data-card="${escapeHtml(node.id)}"`];
  if (accept !== undefined) attrs.push(`data-accept="${accept}"`);
  if (remove) {
    const below = node.kind === "card" ? subtree(map, node.id) : [node.id];
    const parent = node.kind === "card" ? node.parent : undefined;
    attrs.push(
      `data-remove="${node.kind}"`,
      `data-children="${[...map.nodes.values()].filter((n) => node.kind === "card" && n.parent === node.id).length}"`,
      `data-subtree="${below.length}"`,
    );
    if (parent !== undefined) {
      attrs.push(
        `data-parent="${escapeHtml(parent)}"`,
        `data-parent-title="${escapeHtml(map.nodes.get(parent)?.title ?? parent)}"`,
      );
    }
  }
  return `<div ${attrs.join(" ")}></div>`;
}
