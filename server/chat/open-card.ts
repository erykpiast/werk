// The first line of every turn: the open card. See #chat-open-card.
import type { MapState } from "../map/fold";

/** The card that a turn names when the person has none open: the page of the whole tree. See #ui-home. */
export const HOME_CARD = "what";

type Ref = { id: string; title: string };

/** The part of a card that the block reads. */
export type CardView = {
  id: string;
  title: string;
  kind: string;
  status: string;
  who?: string;
  why: string;
  children: Ref[];
  dependsOn: Ref[];
};

/** The view of a card in the folded map, or undefined when the map holds no card with that id. */
export function cardView(map: MapState, id: string): CardView | undefined {
  const node = map.nodes.get(id);
  if (!node) return undefined;
  const ref = (other: string): Ref => ({ id: other, title: map.nodes.get(other)?.title ?? "" });
  const children = [...map.nodes.values()]
    .filter((child) => child.parent === id && !child.ghost && child.kind === "card")
    .map((child) => ({ id: child.id, title: child.title }));
  const dependsOn = map.links
    .filter((link) => link.type === "depends_on" && link.from === id)
    .map((link) => ref(link.to));
  const view: CardView = {
    id,
    title: node.title,
    kind: node.kind,
    status: node.ghost ? "proposed" : node.status,
    why: node.why,
    children,
    dependsOn,
  };
  if (node.who !== undefined) view.who = node.who;
  return view;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const refs = (list: Ref[]) => list.map((ref) => `#${ref.id} "${ref.title}"`).join(", ");

function title(id: string, card: CardView | undefined): string {
  return card ? `#${id} — ${card.title}` : `#${id} — the map holds no card with this id`;
}

/** The whole card as a compact block. A line the card has nothing for is left out. */
function block(id: string, card: CardView | undefined): string {
  const head = `[the map is now at ${title(id, card)}]`;
  if (!card) return head;
  const lines = [head, `kind: ${card.kind}`, `status: ${card.status}`];
  if (card.who) lines.push(`who decides: ${card.who}`);
  const why = oneLine(card.why);
  if (why !== "") lines.push(`why: ${why}`);
  if (card.children.length > 0) lines.push(`children: ${refs(card.children)}`);
  if (card.dependsOn.length > 0) lines.push(`depends_on: ${refs(card.dependsOn)}`);
  return lines.join("\n");
}

export type OpenCard = {
  /** The text that starts the turn. */
  text: string;
  /** What this agent has now heard of the card. Pass it back as `heard` on the agent's next turn. */
  heard: string;
};

/**
 * The line that starts a turn. The whole block goes out when the card differs from what this agent
 * last heard, and always for a new agent (`heard` undefined); a reminder goes out otherwise.
 * No open card means the home card.
 */
export function buildOpenCard(input: {
  id: string | undefined;
  card: CardView | undefined;
  heard: string | undefined;
}): OpenCard {
  const id = input.id === undefined || input.id === "" ? HOME_CARD : input.id;
  const whole = block(id, input.card);
  if (input.heard === whole) return { text: `[still on ${title(id, input.card)}]`, heard: whole };
  return { text: whole, heard: whole };
}
