// Turns the decisions on the board into proposed decided cards. See #build-decision-card and
// #build-agent-decisions. The person is the decider; the person accepts or discards each card.
import { openBoard } from "../board/store";
import { type Answer, AnswerRefused, proposeAnswers } from "../map/propose-answers";
import type { MapStore } from "../map/store";

/** The id of the card a decision becomes: its own id as one word, such as `app-1-d2`. */
export function cardIdOf(decisionId: string): string {
  return decisionId.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

/**
 * Proposes each decision that has no card yet and whose ticket the filter accepts. The decisions
 * are proposed one by one, each marked on the board once it is on the map. A decision the map
 * refuses stops the conversion with an error that names it. Returns the ids of the new cards.
 */
export async function proposeDecisions(
  map: MapStore,
  ticketOf: (ticket: string) => boolean,
): Promise<string[]> {
  const board = await openBoard(map.dir);
  const proposed: string[] = [];
  for (const decision of board.read().board.decisions ?? []) {
    if (decision.card !== undefined || !ticketOf(decision.ticket)) continue;
    const id = cardIdOf(decision.id);
    const answer: Answer = {
      id,
      title: decision.rule,
      why: decision.why,
      body: `Question settled: ${decision.question}`,
      parent: decision.refines,
      basis: decision.basis,
      rejected: decision.options
        .map((option, place) => ({ option, place }))
        .filter(({ place }) => place !== decision.chosen)
        .map(({ option }) => ({ title: option.label, whyNot: option.why || option.label })),
      review: decision.review,
      unchallenged: decision.unchallenged,
    };
    try {
      proposeAnswers(map, [answer], decision.refines, "you");
    } catch (error) {
      if (error instanceof AnswerRefused) {
        throw new AnswerRefused(`decision ${decision.id} stops the conversion: ${error.message}`);
      }
      throw error;
    }
    board.write([{ type: "decision_proposed", id: decision.id, card: id }]);
    proposed.push(id);
  }
  return proposed;
}
