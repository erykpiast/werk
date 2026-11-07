// The event that changes the body or the why of an open or proto card in place. See #agents-cli-write.
import { type EventType, registerEventType } from "../fold";
import { wordsRule } from "./words-rule";

export const edited: EventType = {
  type: "edited",
  check(map, event) {
    const rule = wordsRule(map, event.id);
    if (rule !== undefined) return rule;
    const { body, why } = event;
    if (body === undefined && why === undefined) return "an edit changes the body or the why";
    if (body !== undefined && typeof body !== "string") return "a body is text";
    if (why !== undefined && typeof why !== "string") return "a why is text";
    return undefined;
  },
  apply(map, event) {
    const node = map.nodes.get(event.id as string);
    if (!node) return;
    if (typeof event.body === "string") node.body = event.body;
    if (typeof event.why === "string") node.why = event.why;
  },
};

registerEventType(edited);
