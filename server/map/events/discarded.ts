// The event that drops one ghost from the map. See #map-ghost-carry and #map-ghost-thread.
// The thread of notes under the id stays; the id is remembered so a new add shows a marker.
import { type EventType, registerEventType } from "../fold";

export const discarded: EventType = {
  type: "discarded",
  check(map, event) {
    const { id } = event;
    if (typeof id !== "string" || id === "") return "a discard needs a node id";
    const node = map.nodes.get(id);
    if (!node) return `unknown node ${id}`;
    if (!node.ghost) return `#${id} is real: a discard drops only a ghost`;
    for (const other of map.nodes.values()) {
      if (other.parent === id)
        return `#${other.id} sits under #${id}: a child leaves before its parent`;
    }
    return undefined;
  },
  apply(map, event) {
    const id = event.id as string;
    map.nodes.delete(id);
    map.links = map.links.filter((link) => link.from !== id && link.to !== id);
    map.gone.add(id);
  },
};

registerEventType(discarded);
