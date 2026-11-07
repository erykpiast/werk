// The event that creates one of the two top cards. See #map-tree and #v0-map-create.
import { type Event, type EventType, registerEventType } from "../fold";

export const ROOT_IDS = ["what", "how"];

export const rootAdded: EventType = {
  type: "root_added",
  check(map, event) {
    const { id, title, why } = event;
    if (typeof id !== "string" || !ROOT_IDS.includes(id)) {
      return `a top card is one of ${ROOT_IDS.join(", ")}`;
    }
    if (map.nodes.has(id)) return `card ${id} exists`;
    if (typeof title !== "string" || title === "") return "a card needs a title";
    if (typeof why !== "string") return "a card needs a why";
    return undefined;
  },
  apply(map, event: Event) {
    const id = event.id as string;
    map.nodes.set(id, {
      id,
      kind: "card",
      title: event.title as string,
      why: event.why as string,
      body: typeof event.body === "string" ? event.body : "",
      status: "decided",
      ghost: false,
    });
  },
};

registerEventType(rootAdded);
