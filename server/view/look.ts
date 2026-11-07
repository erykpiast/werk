// What a card looks like wherever it is drawn: its marks as words and its who label.
// See #ui-marks and #ui-card-hero.

import type { BoxProps } from "../../client/cards/box";
import type { IconKind } from "../../client/cards/status-icon";
import type { MapState, Node } from "../map/fold";
import { isStale } from "../map/marks";
import { isPaused, isPostponed } from "../map/pause";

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

/** The box props of a node: its kind or status for the edge, and the marks that tint it. */
export function boxOf(node: Node, look: Look): Omit<BoxProps, "children"> {
  return {
    kind: node.kind,
    edge: node.kind === "card" ? node.status : node.kind,
    stale: look.stale,
    striped: look.postponed || look.paused,
    ghost: look.proposed,
    pending: look.pending,
  };
}

/** The icon before a node's title: its status for a card, its kind for any other node. */
export function iconOf(node: Node): IconKind {
  return node.kind === "card" ? (node.status as IconKind) : (node.kind as IconKind);
}
