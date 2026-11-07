// What a reviewer launch is made of: its model, its tool list, its arguments and its prompt.
// See #map-review-start, #map-review-asks and #pipe-model-per-role.

/** A reviewer reads cards and runs a short check, so it takes the cheaper model. */
export const REVIEWER_MODEL = "claude-sonnet-5-5";

/** The Opus advisor and the effort of every review, whatever model the chat runs on. See #map-review-model. */
export const REVIEWER_ADVISOR = "claude-opus-5-5";
export const REVIEWER_EFFORT = "high";

/** The reviewer's role, which the launch config puts in its environment. */
export const REVIEWER_ROLE = "reviewer";

/** The one call that needs no question: the map's own command line. */
export const REVIEWER_ALLOW = ["Bash(werk:*)"];

/** The arguments after the program name: one-shot, streaming JSON, the auto permission mode. */
export function reviewerArgs(extra: string[] = []): string[] {
  return [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--permission-mode",
    "auto",
    "--allowedTools",
    REVIEWER_ALLOW.join(","),
    "--model",
    REVIEWER_MODEL,
    "--effort",
    REVIEWER_EFFORT,
    "--settings",
    JSON.stringify({ advisorModel: REVIEWER_ADVISOR }),
    ...extra,
  ];
}

/** The prompt of a reviewer: the changed card, the cards it marked, and what a review ends in. */
export function reviewerPrompt(changed: string, marked: string[]): string {
  const list = marked.map((id) => `#${id}`).join(", ");
  return [
    `A person accepted an amend of #${changed}. It marked these cards stale: ${list}.`,
    "",
    "Review each marked card in turn:",
    `1. Read the card, #${changed}, and the reason on each link between them.`,
    "2. If the card still holds, confirm it. List every depends_on target whose reason you read.",
    "3. If the card no longer holds, propose an amend. Never clear the mark of a card that no longer holds.",
    "",
    "A card that the person decides changes only when the person accepts your proposal.",
    "Skip a card that waits on an open or stale basis, and leave a paused mark as it is.",
    "A permission ask that your engine cannot settle is denied at once and nobody answers it.",
    "Judge each card from the map alone, and finish when every marked card is reviewed.",
  ].join("\n");
}
