// The event that records a ticket's merge onto the main line. See #build-merge and #build-merge-red.
// The move to done is its own event, written beside it.
import { type BoardEventType, registerBoardEventType } from "../fold";
import { ticketOf } from "../tickets";

export const ticketMerged: BoardEventType = {
  type: "ticket_merged",
  check(board, event) {
    const ticket = ticketOf(board, event);
    if (typeof ticket === "string") return ticket;
    if (ticket.column !== "merging") return `ticket ${ticket.id} is ${ticket.column}, not merging`;
    const { commit, base, red } = event;
    if (typeof commit !== "string" || commit === "") return "a merge names the commit it made";
    if (typeof base !== "string" || base === "")
      return "a merge names the main line value it began from";
    if (!Array.isArray(red) || !red.every((r) => typeof r === "string")) {
      return "a merge lists the checks that were red there";
    }
    return undefined;
  },
  apply(board, event) {
    const ticket = board.tickets.get(event.id as string);
    if (ticket) ticket.mergeCommit = event.commit as string;
  },
};

registerBoardEventType(ticketMerged);
