// The event that takes a card or option out of the map. See #map-remove and #map-restore.
import { type EventType, registerEventType } from "../fold";
import { applyRemoval, checkRemoval } from "../removal";

export const removed: EventType = {
  type: "removed",
  check(map, event) {
    const { id, reparent } = event;
    if (typeof id !== "string" || id === "") return "a removal needs a node id";
    if (reparent !== undefined && typeof reparent !== "boolean") return "reparent is true or false";
    return checkRemoval(map, id, reparent === true);
  },
  apply(map, event) {
    applyRemoval(map, event.id as string, event.reparent === true);
  },
};

registerEventType(removed);
