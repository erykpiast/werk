// What a card looks like wherever it is drawn: its marks as words and its who label.
// See #ui-marks and #ui-card-hero.
import type { MapState, Node } from "../map/fold";
import { isStale } from "../map/marks";
import { isPaused, isPostponed } from "../map/pause";
import { escapeHtml } from "./html";

export type Look = {
  stale: boolean;
  postponed: boolean;
  paused: boolean;
  proposed: boolean;
  /** A change that waits on a real card: new words, or a removal. See #align-diff-look. */
  pending?: "edit" | "removal";
  /** The author stated that no option was weighed on a card the person decides. */
  unchallenged: boolean;
  /** "you decide", "I decide" or "build it first"; empty when nobody decides yet. */
  who: string;
};

const WHO: Record<string, string> = {
  you: "you decide",
  me: "I decide",
  prototype: "build it first",
};

export function lookOf(map: MapState, node: Node): Look {
  // A ghost derives nothing: it carries no mark but its own.
  const live = !node.ghost;
  const postponed = live && isPostponed(map, node.id);
  return {
    stale: live && isStale(map, node.id),
    postponed,
    paused: live && !postponed && isPaused(map, node.id),
    proposed: node.ghost,
    ...(live && node.pending !== undefined
      ? { pending: node.pending.removal === undefined ? ("edit" as const) : ("removal" as const) }
      : {}),
    unchallenged: node.who === "you" && node.unchallenged !== undefined,
    who: WHO[node.who ?? ""] ?? "",
  };
}

/** The attributes that the stylesheet reads: the edge colour, the red tint and the stripes. */
export function lookAttrs(node: Node, look: Look): string {
  const edge = node.kind === "card" ? node.status : node.kind;
  return (
    `data-kind="${escapeHtml(node.kind)}" data-edge="${escapeHtml(edge)}"` +
    (look.stale ? " data-stale" : "") +
    (look.postponed || look.paused ? " data-striped" : "") +
    (look.proposed ? " data-ghost" : "") +
    (look.pending === undefined ? "" : ` data-pending="${look.pending}"`)
  );
}

export const ring = (mark: string) =>
  `<span class="ring" data-mark="${mark}" aria-hidden="true"></span>`;
export const dot = (status: string) =>
  `<span class="dot" data-status="${status}" aria-hidden="true"></span>`;

/** The who label, with the unchallenged ring beside it. */
export function whoLabel(look: Look): string {
  if (look.who === "" && !look.unchallenged) return "";
  return (
    `<span data-part="who">${escapeHtml(look.who)}` +
    (look.unchallenged ? ring("unchallenged") : "") +
    "</span>"
  );
}
