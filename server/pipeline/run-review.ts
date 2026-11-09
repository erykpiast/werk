// The run review's side of the build: the prompt that lists the run's proposed cards, the grouped
// result read into data for the digest, and the check that ends the session. See #build-run-review.
// Pure: the review session is in run-review-run.ts.

/** A card that the run proposed, as the review prompt lists it. */
export type ProposedCard = { id: string; title: string; parent?: string };

/** What the review did with one card. */
export const REVIEW_ACTIONS = ["kept", "merged", "moved", "discarded", "amended"] as const;
export type ReviewAction = (typeof REVIEW_ACTIONS)[number];

export type ReviewedCard = { id: string; sentence: string; action: ReviewAction };
export type ReviewGroup = { theme: string; cards: ReviewedCard[] };

/** The prompt that asks the review agent to rework every proposed card of the run. */
export function reviewPrompt(cards: ProposedCard[]): string {
  const list = cards.map(
    (card) => `- #${card.id} — ${card.title}${card.parent ? ` (under #${card.parent})` : ""}`,
  );
  return `${[
    "You review the cards that one run proposed. The planner and the builders wrote them without searching the map, so a card may repeat a decided card, contradict one, sit under the wrong parent, or miss its depends_on links. No person is here: you rework the cards, and the person judges the result.",
    `## The proposed cards\n\n${list.join("\n")}`,
    [
      "## What to do for each card",
      "1. Read the card, then search the whole map for a duplicate and for a contradiction.",
      "2. Decide whether the rule belongs only to the planned subtree or is general, and so which card is its parent.",
      "3. When the card needs rework, discard the ghost and propose the reworked card under its parent, with its depends_on links and its rejected options. Write the whole card in one call.",
      "4. When a card contradicts a decided card, propose an amend of the decided card. Do not remove a card; propose the removal.",
      "5. A card that is fine stays as it is.",
      "Accept nothing. Only the person accepts a card.",
    ].join("\n"),
    `## Reply\n\nWhen you finish, reply with one JSON object and nothing else. Group the cards by theme. Each card has one short sentence and what you did with it: ${REVIEW_ACTIONS.join(", ")}. Name the id of the card as it stands after your work.\n\n{"groups":[{"theme":"<a short theme>","cards":[{"id":"<card id>","sentence":"<one short sentence>","action":"<${REVIEW_ACTIONS.join("|")}>"}]}]}`,
  ].join("\n\n")}\n`;
}

/** The first JSON object in a reply, which may sit in a code fence or after a line of text. */
function jsonOf(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

/** The groups of a review reply, or undefined when the reply holds none that can be read. */
export function parseReview(text: string | undefined): ReviewGroup[] | undefined {
  if (text === undefined) return undefined;
  const parsed = jsonOf(text) as { groups?: unknown } | undefined;
  if (!parsed || !Array.isArray(parsed.groups)) return undefined;
  const groups: ReviewGroup[] = [];
  for (const group of parsed.groups as { theme?: unknown; cards?: unknown }[]) {
    if (typeof group?.theme !== "string" || !Array.isArray(group.cards)) return undefined;
    const cards: ReviewedCard[] = [];
    for (const card of group.cards as Partial<ReviewedCard>[]) {
      if (
        typeof card?.id !== "string" ||
        typeof card.sentence !== "string" ||
        !(REVIEW_ACTIONS as readonly string[]).includes(card.action as string)
      ) {
        return undefined;
      }
      cards.push({
        id: card.id.replace(/^#/, ""),
        sentence: card.sentence,
        action: card.action as ReviewAction,
      });
    }
    groups.push({ theme: group.theme, cards });
  }
  return groups;
}

/** The lines the digest prints for a review: each theme, then one line for each card. */
export function reviewLines(groups: ReviewGroup[]): string[] {
  return groups.flatMap((group) => [
    `${group.theme}:`,
    ...group.cards.map((card) => `  #${card.id} (${card.action}): ${card.sentence}`),
  ]);
}

/** Whether the decision log shows an accept that carries the session tag. */
export function acceptedBy(logText: string, session: string): boolean {
  for (const line of logText.split("\n")) {
    if (line === "" || !line.includes(session)) continue;
    try {
      const event = JSON.parse(line) as { type?: unknown; session?: unknown };
      if (event.type === "accepted" && event.session === session) return true;
    } catch {
      // A line that is not JSON is set aside by the fold; it is no accept.
    }
  }
  return false;
}
