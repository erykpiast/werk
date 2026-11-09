// The event that closes the card obligation of one build, by "no new decision" or by a decision.
// See #build-card-obligation and #agents-cli-followed.
import { type EventType, registerEventType } from "../fold";

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

export const obligationClosed: EventType = {
  type: "obligation_closed",
  check(map, event) {
    const { id, how, cards } = event;
    if (!isText(id)) return "an obligation is closed by id";
    const obligation = map.obligations?.[id];
    if (!obligation) return `no obligation ${id} is open`;
    if (obligation.closed) return `obligation ${id} is already closed`;
    if (how !== "followed" && how !== "decided")
      return "an obligation closes as followed or decided";
    if (!Array.isArray(cards) || !cards.every(isText)) return "a close lists card ids";
    if (how === "followed") {
      if (cards.length === 0) return "a followed record names at least one card";
      for (const card of cards) {
        const node = map.nodes.get(card);
        if (node?.kind !== "card" || node.ghost) return `#${card} is not a card of the map`;
        if (node.status !== "decided") return `#${card} is not decided`;
      }
    }
    return undefined;
  },
  apply(map, event) {
    const obligation = map.obligations?.[event.id as string];
    if (obligation) {
      obligation.closed = {
        how: event.how as "followed" | "decided",
        cards: [...(event.cards as string[])],
      };
    }
  },
};

registerEventType(obligationClosed);
