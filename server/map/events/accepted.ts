// The event that makes one ghost real. See #map-ghost and #map-ghost-carry.
// Held links whose ends are now both real go live by themselves: nothing is stored for them.
import { type EventType, registerEventType, tick } from "../fold";

export const accepted: EventType = {
  type: "accepted",
  check(map, event) {
    const { id } = event;
    if (typeof id !== "string" || id === "") return "an accept needs a node id";
    const node = map.nodes.get(id);
    if (!node) return `unknown node ${id}`;
    if (!node.ghost) return `#${id} is not a proposed node: only a ghost is accepted`;
    if (node.parent !== undefined && map.nodes.get(node.parent)?.ghost) {
      return `#${id} sits under #${node.parent}, a ghost: a parent becomes real before its child`;
    }
    return undefined;
  },
  apply(map, event) {
    const node = map.nodes.get(event.id as string);
    if (!node) return;
    node.ghost = false;
    node.liveAt = tick(map);
  },
};

registerEventType(accepted);
