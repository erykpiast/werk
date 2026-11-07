// The event that changes the title of an open or proto card in place. See #agents-cli-write.
import { type EventType, registerEventType } from "../fold";
import { wordsRule } from "./words-rule";

export const retitled: EventType = {
  type: "retitled",
  check(map, event) {
    const rule = wordsRule(map, event.id);
    if (rule !== undefined) return rule;
    if (typeof event.title !== "string" || event.title.trim() === "") return "a card needs a title";
    return undefined;
  },
  apply(map, event) {
    const node = map.nodes.get(event.id as string);
    if (node) node.title = event.title as string;
  },
};

registerEventType(retitled);
