// The event that a quote writes: one excerpt and the supported_by link that holds it to its citing card.
// See #map-excerpt, #map-excerpt-frozen and #map-excerpt-pointer. Only the quote operation writes it.
import { isConversationName } from "../../chat/chat-store";
import { type Event, type EventType, registerEventType, tick } from "../fold";

const SPEAKERS = ["person", "agent"];

const isCount = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0;
const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

/** The id of an excerpt: the citing card's id, a colon, ex and a number. */
function idRule(card: string, id: string): string | undefined {
  const prefix = `${card}:ex`;
  if (!id.startsWith(prefix) || !/^\d+$/.test(id.slice(prefix.length))) {
    return `an excerpt id is the citing card's id, a colon, ex and a number: ${prefix}0`;
  }
  return undefined;
}

/** The first pointer part that is missing or malformed, or undefined. */
function pointerRule(event: Event): string | undefined {
  const { words, conversation, session, line, start, end, speaker, at } = event;
  if (!isText(words)) return "a quote needs its words";
  if (typeof conversation !== "string" || !isConversationName(conversation)) {
    return "a pointer needs a conversation name";
  }
  if (!isText(session)) return "a pointer needs the session of the message";
  if (!isCount(line)) return "a pointer needs the zero-based position of the message";
  if (!isCount(start) || !isCount(end)) return "a pointer needs the span start and end";
  if (end - start !== words.length) {
    return "the span of an excerpt is as long as its words";
  }
  if (typeof speaker !== "string" || !SPEAKERS.includes(speaker)) {
    return `a pointer needs the speaker, ${SPEAKERS.join(" or ")}`;
  }
  if (!isText(at)) return "a pointer needs the time the message was written";
  return undefined;
}

export const quoted: EventType = {
  type: "quoted",
  check(map, event) {
    const { id, card } = event;
    if (!isText(id)) return "an excerpt needs an id";
    if (!isText(card)) return "a quote needs the citing card";
    if (map.nodes.has(id)) return `node ${id} exists`;
    const citing = map.nodes.get(card);
    if (!citing) return `unknown node ${card}`;
    if (citing.kind !== "card") return `#${card} is not a card: only a card cites an excerpt`;
    return idRule(card, id) ?? pointerRule(event);
  },
  apply(map, event) {
    const id = event.id as string;
    const words = event.words as string;
    map.nodes.set(id, {
      id,
      kind: "excerpt",
      title: words,
      why: "",
      body: "",
      status: "decided",
      ghost: true,
      quote: {
        words,
        conversation: event.conversation as string,
        session: event.session as string,
        line: event.line as number,
        start: event.start as number,
        end: event.end as number,
        speaker: event.speaker as "person" | "agent",
        at: event.at as string,
      },
    });
    map.links.push({
      from: event.card as string,
      to: id,
      type: "supported_by",
      why: "",
      at: tick(map),
    });
  },
};

registerEventType(quoted);
