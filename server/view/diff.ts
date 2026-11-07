// A pending change drawn as marks inside the one card. See #align-diff, #align-diff-look and #map-proposal.
// The shared components draw the marks; this file cuts the text into the parts they take.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BodyDiff,
  type DiffBlockProps,
  type DiffLineProps,
  Marked,
  ReasonMark,
} from "../../client/cards/diff";
import { type ResolvedOp, wordParts } from "../map/block-diff";
import type { MapState } from "../map/fold";
import { renderText } from "./text";

/** One line of text with only the changed words marked. */
export function markedLine(old: string, next: string): string {
  const parts =
    old === next ? { head: old, removed: "", added: "", tail: "" } : wordParts(old, next);
  return renderToStaticMarkup(createElement(Marked, { parts }));
}

/** A reason of a link that a proposal changes: the old reason struck and the new one marked. */
export function markedReason(old: string, next: string): string {
  return renderToStaticMarkup(createElement(ReasonMark, { old, next }));
}

const LIST_LINE = /^\s*(?:[-*+]|\d+[.)])\s/;
const isList = (lines: string[]) => lines.every((line) => LIST_LINE.test(line));

const added = (text: string): DiffLineProps => ({ added: text });
const removed = (text: string): DiffLineProps => ({ removed: text });

/** The lines of a block that gained or lost words: list items and lines pair up one by one. */
function elaborated(old: string, next: string): DiffLineProps[] {
  const before = old.split("\n");
  const after = next.split("\n");
  // A block that changes kind shows the old block removed and the new block added.
  if (isList(before) !== isList(after)) return [...before.map(removed), ...after.map(added)];
  const rows: DiffLineProps[] = [];
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    const o = before[i];
    const n = after[i];
    if (o !== undefined && n !== undefined) {
      rows.push({
        parts: o === n ? { head: o, removed: "", added: "", tail: "" } : wordParts(o, n),
      });
    } else if (n !== undefined) rows.push(added(n));
    else if (o !== undefined) rows.push(removed(o));
  }
  return rows;
}

function block(map: MapState, op: ResolvedOp): DiffBlockProps {
  switch (op.tag) {
    case "kept":
      return { tag: "kept", html: renderText(map, op.old as string) };
    case "new":
      return { tag: "new", lines: (op.new as string).split("\n").map(added) };
    case "removed":
      return { tag: "removed", lines: (op.old as string).split("\n").map(removed) };
    case "elaborated":
      return { tag: "elaborated", lines: elaborated(op.old as string, op.new as string) };
  }
}

/** The body of a card with the proposed operations drawn on it, block by block. */
export function renderBodyDiff(map: MapState, ops: ResolvedOp[]): string {
  return renderToStaticMarkup(createElement(BodyDiff, { blocks: ops.map((op) => block(map, op)) }));
}
