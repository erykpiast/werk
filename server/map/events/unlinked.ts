// The event that takes one link out of the map. The log keeps it. See #agents-cli-write.

import { lastOptionRule } from "../decide";
import { type EventType, registerEventType } from "../fold";
import { isLinkType } from "../link-rules";

export const unlinked: EventType = {
  type: "unlinked",
  check(map, event) {
    const { from, to, link } = event;
    if (typeof from !== "string" || typeof to !== "string") return "an unlink needs two nodes";
    if (!isLinkType(link)) {
      return "a link type is one of refines, depends_on, supported_by, alternative_to";
    }
    if (link === "refines") return "a refines link is the parent of a card: move the card instead";
    if (!map.links.some((l) => l.type === link && l.from === from && l.to === to)) {
      return `no ${link} link from ${from} to ${to}`;
    }
    return link === "alternative_to" ? lastOptionRule(map, to as string, from) : undefined;
  },
  apply(map, event) {
    map.links = map.links.filter(
      (l) => !(l.type === event.link && l.from === event.from && l.to === event.to),
    );
  },
};

registerEventType(unlinked);
