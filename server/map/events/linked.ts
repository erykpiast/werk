// The event that makes one link. See #map-links and #map-depends.
// A refines link sets the parent of a card; the other three are kept as links.
import { type EventType, registerEventType, tick } from "../fold";
import { checkLink, isLinkType } from "../link-rules";
import { setParent } from "../tree";

export const linked: EventType = {
  type: "linked",
  check(map, event) {
    const { from, to, link, why } = event;
    if (typeof from !== "string" || typeof to !== "string") return "a link needs two nodes";
    if (!isLinkType(link)) {
      return "a link type is one of refines, depends_on, supported_by, alternative_to";
    }
    if (why !== undefined && typeof why !== "string") return "a reason is text";
    return checkLink(map, from, to, link, why ?? "");
  },
  apply(map, event) {
    const from = event.from as string;
    const to = event.to as string;
    const type = event.link as "refines" | "depends_on" | "supported_by" | "alternative_to";
    if (type === "refines") {
      setParent(map, from, to);
      return;
    }
    const why = typeof event.why === "string" ? event.why : "";
    const same = map.links.find((l) => l.type === type && l.from === from && l.to === to);
    if (same) same.why = why;
    else map.links.push({ from, to, type, why, at: tick(map) });
  },
};

registerEventType(linked);
