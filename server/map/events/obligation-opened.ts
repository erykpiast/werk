// The event that opens the card obligation of one build. See #build-card-obligation.
// The obligation names the build, the ticket and its cited cards; it belongs to no card.
import { type EventType, registerEventType } from "../fold";

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

export const obligationOpened: EventType = {
  type: "obligation_opened",
  check(map, event) {
    const { id, build, ticket, cards } = event;
    if (!isText(id)) return "an obligation needs an id";
    if (map.obligations?.[id]) return `obligation ${id} is already open`;
    if (!isText(build)) return "an obligation names its build";
    if (!isText(ticket)) return "an obligation names its ticket";
    if (!Array.isArray(cards) || !cards.every(isText)) return "an obligation lists card ids";
    return undefined;
  },
  apply(map, event) {
    map.obligations ??= {};
    map.obligations[event.id as string] = {
      build: event.build as string,
      ticket: event.ticket as string,
      cards: [...(event.cards as string[])],
    };
  },
};

registerEventType(obligationOpened);
