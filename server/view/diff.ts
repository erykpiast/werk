// A pending change drawn as marks inside the one card. See #align-diff, #align-diff-look and #map-proposal.
// Added words carry a blue mark and removed words a red strikethrough; a kept word carries none.
import { type ResolvedOp, wordParts } from "../map/block-diff";
import type { MapState } from "../map/fold";
import { escapeHtml } from "./html";
import { renderText } from "./text";

const added = (text: string) => `<ins data-change="added">${escapeHtml(text)}</ins>`;
const removed = (text: string) => `<del data-change="removed">${escapeHtml(text)}</del>`;

/** One line of text with only the changed words marked. */
export function markedLine(old: string, next: string): string {
  if (old === next) return escapeHtml(old);
  const parts = wordParts(old, next);
  return (
    escapeHtml(parts.head) +
    (parts.removed === "" ? "" : removed(parts.removed)) +
    (parts.added === "" ? "" : added(parts.added)) +
    escapeHtml(parts.tail)
  );
}

/** A reason of a link that a proposal changes: the old reason struck and the new one marked. */
export function markedReason(old: string, next: string): string {
  return (old === "" ? "" : removed(old)) + (next === "" ? "" : added(next));
}

const LIST_LINE = /^\s*(?:[-*+]|\d+[.)])\s/;
const isList = (lines: string[]) => lines.every((line) => LIST_LINE.test(line));

const line = (html: string) => `<div data-part="diff-line">${html}</div>`;

/** The lines of a block that gained or lost words: list items and lines pair up one by one. */
function elaborated(old: string, next: string): string {
  const before = old.split("\n");
  const after = next.split("\n");
  // A block that changes kind shows the old block removed and the new block added.
  if (isList(before) !== isList(after)) {
    return before.map((l) => line(removed(l))).join("") + after.map((l) => line(added(l))).join("");
  }
  const rows: string[] = [];
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    const o = before[i];
    const n = after[i];
    if (o !== undefined && n !== undefined) rows.push(line(markedLine(o, n)));
    else if (n !== undefined) rows.push(line(added(n)));
    else if (o !== undefined) rows.push(line(removed(o)));
  }
  return rows.join("");
}

function block(map: MapState, op: ResolvedOp): string {
  switch (op.tag) {
    case "kept":
      return `<div data-block="kept">${renderText(map, op.old as string)}</div>`;
    case "new":
      return `<div data-block="added">${(op.new as string)
        .split("\n")
        .map((l) => line(added(l)))
        .join("")}</div>`;
    case "removed":
      return `<div data-block="removed">${(op.old as string)
        .split("\n")
        .map((l) => line(removed(l)))
        .join("")}</div>`;
    case "elaborated":
      return `<div data-block="elaborated">${elaborated(op.old as string, op.new as string)}</div>`;
  }
}

/** The body of a card with the proposed operations drawn on it, block by block. */
export function renderBodyDiff(map: MapState, ops: ResolvedOp[]): string {
  return ops.map((op) => block(map, op)).join("");
}
