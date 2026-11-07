// The event that clears every kill criterion of a card. See #map-kill and #map-frozen.
import { type EventType, registerEventType } from "../fold";

export const killCleared: EventType = {
  type: "kill_cleared",
  check(map, event) {
    const { id } = event;
    if (typeof id !== "string" || id === "") return "a clear needs a card id";
    const node = map.nodes.get(id);
    if (!node) return `unknown node ${id}`;
    if (node.status === "decided") {
      return `#${id} is decided: clearing its kill criteria would take away a fact it had`;
    }
    return undefined;
  },
  apply(map, event) {
    const node = map.nodes.get(event.id as string);
    if (node) node.kill = [];
  },
};

registerEventType(killCleared);
