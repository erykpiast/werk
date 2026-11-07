// The event that waives the basis or the option fact with a written reason. See #map-contract.
import { type EventType, registerEventType } from "../fold";

const FACTS = ["basis", "option"];

export const waived: EventType = {
  type: "waived",
  check(map, event) {
    const { id, fact, reason } = event;
    if (typeof id !== "string" || id === "") return "a waiver needs a card id";
    const node = map.nodes.get(id);
    if (!node) return `unknown node ${id}`;
    if (node.kind !== "card") return `#${id} is not a card`;
    if (typeof fact !== "string" || !FACTS.includes(fact)) {
      return `a waiver is for the basis or the option; who decides and a kill criterion cannot be waived`;
    }
    if (typeof reason !== "string" || reason.trim() === "") {
      return "a waiver needs a reason, not an empty value";
    }
    if (node.status === "decided") {
      return `#${id} is decided: a waiver is frozen, and a change to it is an amend`;
    }
    return undefined;
  },
  apply(map, event) {
    const node = map.nodes.get(event.id as string);
    if (!node) return;
    if (event.fact === "basis") node.noBasis = event.reason as string;
    else node.unchallenged = event.reason as string;
  },
};

registerEventType(waived);
