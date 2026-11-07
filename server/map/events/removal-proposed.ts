// The event that stages a removal as a card's one pending change. See #map-remove.
// The card stays in the map until the person accepts the removal.
import { type EventType, registerEventType } from "../fold";
import { checkRemoval } from "../removal";
import { pendingRule } from "./proposed";

export const removalProposed: EventType = {
  type: "removal_proposed",
  check(map, event) {
    const { id, reparent } = event;
    const rule = pendingRule(map, id);
    if (rule !== undefined) return rule;
    if (reparent !== undefined && typeof reparent !== "boolean") return "reparent is true or false";
    return checkRemoval(map, id as string, reparent === true);
  },
  apply(map, event) {
    const node = map.nodes.get(event.id as string);
    if (node) node.pending = { removal: { reparent: event.reparent === true } };
  },
};

registerEventType(removalProposed);
