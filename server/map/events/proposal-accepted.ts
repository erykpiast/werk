// The event that commits a card's pending change of words. See #map-proposal and #map-frozen.
// On a decided card it is the amend: the decide check runs on the new version, the card stays decided,
// its own stale marks clear, and the next hop is marked with the change "amended".
import { decideCheck, formatRefusal } from "../decide";
import { type EventType, type MapState, type Node, registerEventType, tick } from "../fold";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The card as it reads once the pending change is in. */
function merged(node: Node): Node {
  const pending = node.pending ?? {};
  return {
    ...node,
    ...(pending.title === undefined ? {} : { title: pending.title }),
    ...(pending.why === undefined ? {} : { why: pending.why }),
    ...(pending.body === undefined ? {} : { body: pending.body }),
    ...(pending.who === undefined ? {} : { who: pending.who }),
    ...(pending.noBasis === undefined ? {} : { noBasis: pending.noBasis }),
    ...(pending.unchallenged === undefined ? {} : { unchallenged: pending.unchallenged }),
  };
}

/** The words that the trace shows: the proposal's why, else its title, else what it changed. */
function sentence(node: Node): string {
  const pending = node.pending ?? {};
  if (pending.why !== undefined && pending.why.trim() !== "") return pending.why;
  if (pending.title !== undefined) return pending.title;
  const parts: [string, unknown][] = [
    ["body", pending.body],
    ["who decides", pending.who],
    ["no basis", pending.noBasis],
    ["unchallenged", pending.unchallenged],
    ["link reason", pending.links],
  ];
  return `changed: ${parts
    .filter(([, v]) => v !== undefined)
    .map(([k]) => k)
    .join(", ")}`;
}

export const proposalAccepted: EventType = {
  type: "proposal_accepted",
  check(map, event) {
    const { id, date } = event;
    if (typeof id !== "string" || id === "") return "an accept needs a card id";
    const node = map.nodes.get(id);
    if (!node) return `unknown node ${id}`;
    const pending = node.pending;
    if (pending === undefined || pending.removal !== undefined) {
      return `#${id} has no pending change of words to accept`;
    }
    for (const target of Object.keys(pending.links ?? {})) {
      if (!map.links.some((l) => l.type === "depends_on" && l.from === id && l.to === target)) {
        return `#${id} no longer depends on #${target}: discard the proposal and propose again`;
      }
    }
    if (node.status !== "decided") return undefined;
    if (typeof date !== "string" || !DATE.test(date)) return "an amend needs a date as YYYY-MM-DD";
    const view: MapState = { ...map, nodes: new Map(map.nodes).set(id, merged(node)) };
    const missing = decideCheck(view, id);
    if (missing.length === 0) return undefined;
    return `the change would leave #${id} without a fact it needs\n${formatRefusal(id, missing)}`;
  },
  apply(map, event) {
    const id = event.id as string;
    const node = map.nodes.get(id);
    if (!node?.pending) return;
    const pending = node.pending;
    const why = sentence(node);
    const next = merged(node);
    node.title = next.title;
    node.why = next.why;
    node.body = next.body;
    if (next.who !== undefined) node.who = next.who;
    if (next.noBasis !== undefined) node.noBasis = next.noBasis;
    if (next.unchallenged !== undefined) node.unchallenged = next.unchallenged;
    for (const [target, reason] of Object.entries(pending.links ?? {})) {
      const link = map.links.find(
        (l) => l.type === "depends_on" && l.from === id && l.to === target,
      );
      if (link) link.why = reason;
    }
    delete node.pending;
    if (node.status !== "decided") return;
    node.confirmedAt = tick(map);
    map.changes.push({ id, reason: "amended", why, date: event.date as string, at: tick(map) });
  },
};

registerEventType(proposalAccepted);
