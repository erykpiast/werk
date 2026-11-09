// Files a follow-up ticket of a source ticket: a new ticket file under the next free number of the
// source's subtree, placed on the board, waiting on the source. See #build-grade-defer. The build loop
// files one for small grader gaps, and the merge queue files one for a red check at the merge.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openBoard } from "../board/store";
import { LOG_FILE } from "../map/store";
import { cardVersions, versionOf } from "../ticket/card-version";
import { formatFailure } from "../ticket/failure";
import { findTicketFile } from "../ticket/files";
import { type FollowUpInput, followUpText, type QuotedGap } from "../ticket/follow-up-text";
import { ownChecks } from "../ticket/own-checks";
import { parseTicket, ticketNumber } from "../ticket/parse";
import { placeEvents } from "../ticket/place-plan";

export type FileFollowUp = {
  /** The folder of the project's map; the plan folders sit under it. */
  mapDir: string;
  /** The id of the source ticket. */
  source: string;
  gaps: QuotedGap[];
};

export type Filed = { filed: true; id: string; file: string } | { filed: false; reason: string };

/** The split of a ticket id into its subtree and number. */
function splitId(id: string): { subtree: string; number: number } {
  const at = id.lastIndexOf("/");
  return { subtree: id.slice(0, at), number: Number(id.slice(at + 1)) };
}

/**
 * Writes the follow-up file and places it. A follow-up that fails the own ticket checks is not
 * written and not placed; the reason lists each failure.
 */
export async function fileFollowUp(request: FileFollowUp): Promise<Filed> {
  const { mapDir, source, gaps } = request;
  if (gaps.length === 0) return { filed: false, reason: "no gap to quote" };
  const { subtree, number } = splitId(source);
  const folder = join(mapDir, "plans", subtree, "tickets");
  const sourceFile = findTicketFile(folder, number);
  if (sourceFile === undefined) {
    return { filed: false, reason: `no ticket file for ${source} in ${folder}` };
  }
  const sourceText = readFileSync(sourceFile, "utf8");
  const board = await openBoard(mapDir);
  const folded = board.read().board;

  // The next free number: after every file of the folder and every ticket the board holds for the subtree.
  const used = [
    ...readdirSync(folder).map((name) => ticketNumber(name)),
    ...[...folded.tickets.keys()]
      .filter((id) => id.startsWith(`${subtree}/`))
      .map((id) => splitId(id).number),
  ].filter((n): n is number => n !== undefined && Number.isFinite(n));
  const next = Math.max(0, ...used) + 1;
  const digits = /^\d+/.exec(sourceFile.split("/").pop() ?? "")?.[0].length ?? 2;
  const name = `${String(next).padStart(digits, "0")}-follow-up-of-${number}.md`;

  const input: FollowUpInput = {
    sourceTitle: parseTicket("source", sourceText).header.title ?? source,
    sourceNumber: number,
    sourceText,
    gaps,
  };
  const text = followUpText(input);
  const ticket = parseTicket(name, text);
  const failures = ownChecks(ticket);
  if (failures.length > 0) {
    return { filed: false, reason: failures.map(formatFailure).join("; ") };
  }

  const file = join(folder, name);
  if (existsSync(file)) return { filed: false, reason: `${file} exists` };
  writeFileSync(file, text);
  const versions = cardVersions(readFileSync(join(mapDir, LOG_FILE), "utf8"));
  const { events } = placeEvents({
    subtree,
    tickets: [ticket],
    passed: [ticket],
    own: [],
    set: [],
    board: folded,
    version: (card) => versionOf(versions, card),
  });
  board.write(
    events.map((event) => (event.type === "ticket_planned" ? { ...event, source } : event)),
  );
  return { filed: true, id: `${subtree}/${next}`, file };
}
