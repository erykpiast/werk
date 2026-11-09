// Reads how many spec stories a ticket delivers from its plan file. See #ms-trend-size.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { findTicketFile } from "../ticket/files";
import { parseTicket } from "../ticket/parse";

/** The number of stories of each ticket id; a ticket with no file or no story counts as 1. */
export function storiesReader(mapDir: string): (ticket: string) => number {
  return (ticket) => {
    const slash = ticket.lastIndexOf("/");
    const number = Number(ticket.slice(slash + 1));
    if (slash < 1 || !Number.isInteger(number)) return 1;
    const file = findTicketFile(join(mapDir, "plans", ticket.slice(0, slash), "tickets"), number);
    if (file === undefined || !existsSync(file)) return 1;
    const stories = (parseTicket("ticket", readFileSync(file, "utf8")).header.stories ?? "")
      .split(",")
      .filter((story) => story.trim() !== "");
    return Math.max(1, stories.length);
  };
}
