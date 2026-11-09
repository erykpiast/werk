// The cited-card watch: a program that blocks every open ticket whose cited card changed since the
// plan. See #plan-ticket-watch, #plan-ticket-watch-folder and #plan-ticket-watch-seen.
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { BoardState } from "../board/fold";
import { BOARD_FILE, openBoard } from "../board/store";
import { loadEventTypes } from "../map/load-events";
import { LOG_FILE, MAP_FOLDER } from "../map/store";
import { type LogScan, scanLog } from "./card-version";

/** The change that blocks one ticket: each changed cited card with its kind of change. */
export type TicketMark = { id: string; changed: { card: string; kind: string }[]; reason: string };

/** The tickets to block: open, not archived, and with a cited card changed after its recorded version. */
export function marksFor(board: BoardState, scan: LogScan): TicketMark[] {
  const marks: TicketMark[] = [];
  for (const ticket of board.tickets.values()) {
    if (ticket.archived || !["ready", "blocked"].includes(ticket.column)) continue;
    const changed = Object.entries(ticket.cards ?? {})
      .filter(([card, version]) => (scan.versions.get(card) ?? 0) > version)
      .map(([card]) => ({ card, kind: scan.kinds.get(card) ?? "change" }));
    if (changed.length === 0) continue;
    const same =
      ticket.marked !== undefined &&
      Object.keys(ticket.marked).length === changed.length &&
      changed.every(({ card, kind }) => ticket.marked?.[card] === kind);
    if (same) continue;
    const reason = `cited ${changed.map(({ card, kind }) => `#${card} ${kind}`).join(", ")}`;
    marks.push({ id: ticket.id, changed, reason });
  }
  return marks;
}

/**
 * One run of the watch over a map folder. A decision log that is not in a project's map folder is
 * ignored. A failed run writes an error and marks nothing.
 */
export async function runTicketWatch(
  mapDir: string,
  onError: (message: string) => void = (message) => console.error(message),
): Promise<void> {
  try {
    const logPath = join(mapDir, LOG_FILE);
    if (basename(mapDir) !== MAP_FOLDER || !existsSync(logPath)) return;
    await loadEventTypes();
    const store = await openBoard(mapDir);
    if (!existsSync(join(mapDir, BOARD_FILE))) return;
    const scan = scanLog(readFileSync(logPath, "utf8"));
    const marks = marksFor(store.read().board, scan);
    if (marks.length === 0) return;
    const seen = { log: logPath, events: scan.events, cards: scan.cards };
    store.write(marks.map((mark) => ({ type: "ticket_marked", ...mark, seen, actor: "watch" })));
  } catch (error) {
    onError(`ticket watch failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
