// The event that sets who decides a card. See #map-contract and #map-frozen.
import { type EventType, registerEventType } from "../fold";

const WHO = ["you", "me", "prototype"];

export const whoSet: EventType = {
  type: "who_set",
  check(map, event) {
    const { id, who } = event;
    if (typeof id !== "string" || id === "") return "a who needs a card id";
    const node = map.nodes.get(id);
    if (!node) return `unknown node ${id}`;
    if (node.kind !== "card") return `#${id} is not a card`;
    if (typeof who !== "string" || !WHO.includes(who)) {
      return `who decides is one of ${WHO.join(", ")}`;
    }
    if (node.status === "decided") {
      return `#${id} is decided: who decides is frozen, and a change to it is an amend`;
    }
    return undefined;
  },
  apply(map, event) {
    const node = map.nodes.get(event.id as string);
    if (node) node.who = event.who as string;
  },
};

registerEventType(whoSet);
