// The event that reopens a decided or postponed card. See #map-reopen and #map-marks.
// It records the reason, the text typed with it and the date. The marks it causes are derived from it.
import { type ChangeReason, type EventType, registerEventType, tick } from "../fold";

export const REOPEN_REASONS: ChangeReason[] = ["invalidated", "rejected", "postponed"];

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const reopened: EventType = {
  type: "reopened",
  check(map, event) {
    const { id, reason, why, date } = event;
    if (typeof id !== "string" || id === "") return "a reopen needs a card id";
    const node = map.nodes.get(id);
    if (!node) return `unknown node ${id}`;
    if (node.kind !== "card" || node.ghost)
      return `#${id} is not a real card: only a real card reopens`;
    if (typeof reason !== "string" || !(REOPEN_REASONS as string[]).includes(reason)) {
      return `a reopen reason is one of ${REOPEN_REASONS.join(", ")}`;
    }
    if (why !== undefined && typeof why !== "string") return "a reason text is text";
    if (typeof date !== "string" || !DATE.test(date)) return "a reopen needs a date as YYYY-MM-DD";
    if (node.status !== "decided" && !isPostponed(map.changes, id, node.status)) {
      return `#${id} is ${node.status}: an open card has nothing to reopen`;
    }
    return undefined;
  },
  apply(map, event) {
    const node = map.nodes.get(event.id as string);
    if (!node) return;
    node.status = "open";
    map.changes.push({
      id: node.id,
      reason: event.reason as ChangeReason,
      why: typeof event.why === "string" ? event.why : "",
      date: event.date as string,
      at: tick(map),
    });
  },
};

/** A card is postponed while its last change is a postponement and it is not decided again. */
function isPostponed(
  changes: { id: string; reason: string }[],
  id: string,
  status: string,
): boolean {
  if (status === "decided") return false;
  const last = changes.filter((change) => change.id === id).at(-1);
  return last?.reason === "postponed";
}

registerEventType(reopened);
