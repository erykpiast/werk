// The event that adds one note to the thread of a card id. See #agents-cli-convos and #map-ghost-thread.
import { type Event, type EventType, registerEventType } from "../fold";

const SPEAKERS = ["agent", "person"];

export const noted: EventType = {
  type: "noted",
  check(map, event) {
    const { id, by, text } = event;
    if (typeof id !== "string" || id === "") return "a note needs a card id";
    if (!map.nodes.has(id)) return `unknown node ${id}`;
    if (typeof by !== "string" || !SPEAKERS.includes(by)) {
      return `a note is by ${SPEAKERS.join(" or ")}`;
    }
    if (typeof text !== "string" || text.trim() === "") return "a note needs text";
    return undefined;
  },
  apply(map, event: Event, line = 0) {
    map.notes.push({
      seq: line,
      id: event.id as string,
      by: event.by as "agent" | "person",
      text: event.text as string,
    });
  },
};

registerEventType(noted);
