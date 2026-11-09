// Finds a ticket's file in its subtree's plan folder. See #plan-ticket-shape.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ticketNumber } from "./parse";

/** The ticket file of a ticket id: the file in the folder whose leading digits are the ticket's number. */
export function findTicketFile(folder: string, number: number): string | undefined {
  if (!existsSync(folder)) return undefined;
  const name = readdirSync(folder)
    .filter((file) => file.endsWith(".md") && ticketNumber(file) === number)
    .sort()[0];
  return name === undefined ? undefined : join(folder, name);
}
