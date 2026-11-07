// The event that drops a card's pending change, a change of words or a removal. See #map-proposal.
import { type EventType, registerEventType } from "../fold";

export const proposalDiscarded: EventType = {
  type: "proposal_discarded",
  check(map, event) {
    const { id } = event;
    if (typeof id !== "string" || id === "") return "a discard needs a node id";
    const node = map.nodes.get(id);
    if (!node) return `unknown node ${id}`;
    if (node.pending === undefined) return `#${id} has no pending change to discard`;
    return undefined;
  },
  apply(map, event) {
    const node = map.nodes.get(event.id as string);
    if (node) delete node.pending;
  },
};

registerEventType(proposalDiscarded);
