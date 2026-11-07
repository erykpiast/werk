// The event that changes a card's status. See #map-life and #map-contract.
// A move to decided runs the decide check; a decided card moves back only by a reopen.
import { decideCheck, formatRefusal } from "../decide";
import { type EventType, registerEventType } from "../fold";

const STATUSES = ["open", "proto", "decided"];

export const statusSet: EventType = {
  type: "status_set",
  check(map, event) {
    const { id, status } = event;
    if (typeof id !== "string" || id === "") return "a status change needs a card id";
    const node = map.nodes.get(id);
    if (!node) return `unknown node ${id}`;
    if (node.kind !== "card") return `#${id} is not a card: only a card has a status to change`;
    if (typeof status !== "string" || !STATUSES.includes(status)) {
      return `a status is one of ${STATUSES.join(", ")}`;
    }
    if (node.status === "decided") {
      return `#${id} is decided: a decided card moves back only by a reopen`;
    }
    if (status !== "decided") return undefined;
    const missing = decideCheck(map, id);
    return missing.length === 0 ? undefined : formatRefusal(id, missing);
  },
  apply(map, event) {
    const node = map.nodes.get(event.id as string);
    if (node) node.status = event.status as string;
  },
};

registerEventType(statusSet);
