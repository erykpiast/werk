// The event that proposes a node as a ghost. See #map-ghost, #map-tree and #map-links.
import { type EventType, type NodeKind, registerEventType, tick } from "../fold";
import { checkParent } from "../tree";

const KINDS: NodeKind[] = ["card", "option", "source", "excerpt"];
const STATUSES = ["open", "proto"];
const WHO = ["you", "me", "prototype"];

/** Text fields that are optional on an event, and the node kinds that may carry each. */
const TEXT_FIELDS: [field: string, kinds: NodeKind[]][] = [
  ["why_not", ["option"]],
  ["url", ["source"]],
  ["finding", ["source"]],
  ["no_basis", ["card"]],
  ["unchallenged", ["card"]],
  ["obligation", ["card", "option", "source"]],
];

export const added: EventType = {
  type: "added",
  check(map, event) {
    const { id, kind, title, why, body, parent, status, who } = event;
    if (typeof id !== "string" || id === "") return "a node needs an id";
    if (map.nodes.has(id)) return `node ${id} exists`;
    if (typeof kind !== "string" || !KINDS.includes(kind as NodeKind)) {
      return `a node kind is one of ${KINDS.join(", ")}`;
    }
    if (kind === "excerpt") {
      return "an add refuses an excerpt: only a quote of a conversation makes one";
    }
    if (typeof title !== "string" || title === "") return "a node needs a title";
    if (typeof why !== "string") return "a node needs a why";
    if (body !== undefined && typeof body !== "string") return "a body is text";
    if (status === "decided") {
      return "an add proposes a ghost and refuses the decided status: a card reaches decided only through the decide check";
    }
    if (status !== undefined && !(typeof status === "string" && STATUSES.includes(status))) {
      return `a proposed node has the status ${STATUSES.join(" or ")}`;
    }
    if (who !== undefined && !(typeof who === "string" && WHO.includes(who))) {
      return `who decides is one of ${WHO.join(", ")}`;
    }
    for (const [field, kinds] of TEXT_FIELDS) {
      const value = event[field];
      if (value === undefined) continue;
      if (typeof value !== "string" || value.trim() === "") {
        return `${field} needs a reason or text, not an empty value`;
      }
      if (!kinds.includes(kind as NodeKind)) return `${field} belongs to a ${kinds.join(" or ")}`;
    }
    if (kind === "card") {
      if (typeof parent !== "string") return "a card sits under a parent";
      return checkParent(map, id, parent);
    }
    if (parent !== undefined) return `a${kind === "option" ? "n" : ""} ${kind} takes no parent`;
    return undefined;
  },
  apply(map, event, line = 0) {
    const id = event.id as string;
    if (map.gone.delete(id)) map.markers.push({ seq: line, id });
    const text = (field: string) => (typeof event[field] === "string" ? event[field] : undefined);
    const optional = (key: string, field: string) => {
      const value = text(field);
      return value === undefined ? {} : { [key]: value };
    };
    map.nodes.set(id, {
      id,
      kind: event.kind as NodeKind,
      title: event.title as string,
      why: event.why as string,
      body: typeof event.body === "string" ? event.body : "",
      status: typeof event.status === "string" ? event.status : "open",
      ...(typeof event.parent === "string" ? { parent: event.parent, parentAt: tick(map) } : {}),
      ghost: true,
      ...optional("who", "who"),
      ...optional("noBasis", "no_basis"),
      ...optional("unchallenged", "unchallenged"),
      ...optional("whyNot", "why_not"),
      ...optional("url", "url"),
      ...optional("finding", "finding"),
      ...optional("obligation", "obligation"),
    });
  },
};

registerEventType(added);
