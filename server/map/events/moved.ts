// The event that moves a card under another parent. See #map-tree.
import { type EventType, registerEventType } from "../fold";
import { checkParent, setParent } from "../tree";

export const moved: EventType = {
  type: "moved",
  check(map, event) {
    const { id, parent } = event;
    if (typeof id !== "string" || typeof parent !== "string")
      return "a move needs a card and a parent";
    const node = map.nodes.get(id);
    if (!node) return `unknown node ${id}`;
    if (node.kind !== "card") return `${id} is not a card`;
    if (node.parent === undefined) return `#${id} is a top card and has no parent to change`;
    return checkParent(map, id, parent);
  },
  apply(map, event) {
    setParent(map, event.id as string, event.parent as string);
  },
};

registerEventType(moved);
