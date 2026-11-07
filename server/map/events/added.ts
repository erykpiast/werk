// The event that proposes a node as a ghost. See #map-ghost, #map-tree and #map-links.
import { type EventType, type NodeKind, registerEventType } from "../fold";

const KINDS: NodeKind[] = ["card", "option", "source", "excerpt"];
const STATUSES = ["open", "proto"];

export const added: EventType = {
  type: "added",
  check(map, event) {
    const { id, kind, title, why, body, parent, status } = event;
    if (typeof id !== "string" || id === "") return "a node needs an id";
    if (map.nodes.has(id)) return `node ${id} exists`;
    if (typeof kind !== "string" || !KINDS.includes(kind as NodeKind)) {
      return `a node kind is one of ${KINDS.join(", ")}`;
    }
    if (typeof title !== "string" || title === "") return "a node needs a title";
    if (typeof why !== "string") return "a node needs a why";
    if (body !== undefined && typeof body !== "string") return "a body is text";
    if (status !== undefined && !(typeof status === "string" && STATUSES.includes(status))) {
      return `a proposed node has the status ${STATUSES.join(" or ")}`;
    }
    if (kind === "card") {
      if (typeof parent !== "string") return "a card sits under a parent";
      if (!map.nodes.has(parent)) return `unknown node ${parent}`;
      if (map.nodes.get(parent)?.kind !== "card") return `${parent} is not a card`;
    } else if (parent !== undefined) {
      return `a${kind === "option" ? "n" : ""} ${kind} takes no parent`;
    }
    return undefined;
  },
  apply(map, event) {
    const id = event.id as string;
    map.nodes.set(id, {
      id,
      kind: event.kind as NodeKind,
      title: event.title as string,
      why: event.why as string,
      body: typeof event.body === "string" ? event.body : "",
      status: typeof event.status === "string" ? event.status : "open",
      ...(typeof event.parent === "string" ? { parent: event.parent } : {}),
      ghost: true,
    });
  },
};

registerEventType(added);
