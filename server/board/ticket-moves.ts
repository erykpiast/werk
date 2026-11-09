// The ticket columns and the moves between them. See #pipe-ticket-moves.
export const COLUMNS = ["blocked", "ready", "building", "merging", "done"] as const;
export type Column = (typeof COLUMNS)[number];

/** Every allowed move, by the column it leaves. A done ticket never moves. */
const MOVES: Record<Column, readonly Column[]> = {
  blocked: ["ready"],
  ready: ["blocked", "building"],
  building: ["merging", "ready", "blocked"],
  merging: ["done", "ready", "building"],
  done: [],
};

/** Archive ends a running build, so a merging or done ticket cannot be archived. */
const ARCHIVABLE: readonly Column[] = ["ready", "blocked", "building"];

export function isColumn(value: unknown): value is Column {
  return typeof value === "string" && (COLUMNS as readonly string[]).includes(value);
}

/** The rule a move breaks, or undefined when a card names it. */
export function moveRule(from: Column, to: Column): string | undefined {
  if (from === "done") return "a done ticket never moves";
  if (MOVES[from].includes(to)) return undefined;
  return `a ticket moves only along a move that a card names, and ${from} to ${to} is not one`;
}

/** A move into blocked, and a move from blocked to ready, carry a reason. */
export function needsReason(from: Column, to: Column): boolean {
  return to === "blocked" || (from === "blocked" && to === "ready");
}

export function canArchive(column: Column): boolean {
  return ARCHIVABLE.includes(column);
}

/** A ticket id on the board: the subtree id, a slash and the number. */
export function isTicketId(value: unknown): value is string {
  return typeof value === "string" && /^[^/\s#]+\/[0-9]+$/.test(value);
}
