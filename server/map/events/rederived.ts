// The event that clears the stale marks of one card after a confirm. See #map-review-confirm.
// The marks are derived, so the event only records the tick of the confirm.
import { confirmRefusal } from "../confirm";
import { type EventType, registerEventType, tick } from "../fold";

export const rederived: EventType = {
  type: "rederived",
  check(map, event) {
    const { id, confirm } = event;
    if (typeof id !== "string" || id === "") return "a confirm needs a card id";
    if (!Array.isArray(confirm) || confirm.some((target) => typeof target !== "string")) {
      return "a confirm lists card ids";
    }
    return confirmRefusal(map, id, confirm as string[]);
  },
  apply(map, event) {
    const node = map.nodes.get(event.id as string);
    if (node) node.confirmedAt = tick(map);
  },
};

registerEventType(rederived);
