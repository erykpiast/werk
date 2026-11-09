// The event that records the card a decision became when its run ended. See #build-agent-decisions.
// The decision keeps the card's id, so a second conversion skips it.
import { type BoardEventType, registerBoardEventType } from "../fold";

export const decisionProposed: BoardEventType = {
  type: "decision_proposed",
  check(board, event) {
    const { id, card } = event;
    if (typeof card !== "string" || card === "") return "a proposed decision names its card";
    const found = board.decisions?.find((d) => d.id === id);
    if (!found) return `no decision ${String(id)} is on the board`;
    if (found.card !== undefined)
      return `decision ${found.id} is already proposed as #${found.card}`;
    return undefined;
  },
  apply(board, event) {
    const found = board.decisions?.find((d) => d.id === event.id);
    if (found) found.card = event.card as string;
  },
};

registerBoardEventType(decisionProposed);
