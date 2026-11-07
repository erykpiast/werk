// The event that stages a change of words on a real card. See #map-proposal and #map-proposal-reason.
// The change waits as the card's one pending change until the person accepts or discards it.
import { resolveOps } from "../block-diff";
import { type EventType, type MapState, type Pending, registerEventType } from "../fold";

const WHO = ["you", "me", "prototype"];

const isText = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

/** The rule that a map breaks for a card to take a staged change, or undefined. */
export function pendingRule(map: MapState, id: unknown): string | undefined {
  if (typeof id !== "string" || id === "") return "a proposal needs a card id";
  const node = map.nodes.get(id);
  if (!node) return `unknown node ${id}`;
  if (node.ghost) {
    return `#${id} is a proposed ghost and its words are frozen: discard it and propose it again with the new words`;
  }
  if (node.pending !== undefined) {
    return `#${id} already has a pending change: the person accepts or discards it before another is staged`;
  }
  return undefined;
}

/** The first rule that the link reasons of a proposal break, or undefined. */
function linksRule(map: MapState, id: string, links: unknown): string | undefined {
  if (typeof links !== "object" || links === null || Array.isArray(links)) {
    return "link reasons are an object from a card id to a reason";
  }
  for (const [target, why] of Object.entries(links)) {
    if (!isText(why)) return `the new reason for the link to #${target} needs text`;
    const same = map.links.some(
      (link) => link.type === "depends_on" && link.from === id && link.to === target,
    );
    if (!same) {
      return `#${id} has no depends_on link to #${target}: a proposal changes the reason of an existing link, and a link is added or removed on its own`;
    }
  }
  return undefined;
}

export const proposed: EventType = {
  type: "proposed",
  check(map, event) {
    const { id, title, why, ops, who, no_basis, unchallenged, links } = event;
    const rule = pendingRule(map, id);
    if (rule !== undefined) return rule;
    const node = map.nodes.get(id as string);
    if (node?.kind !== "card") return `#${id} is not a card: only a card has words to propose`;
    if (title !== undefined && !isText(title)) return "a card needs a title";
    if (why !== undefined && typeof why !== "string") return "a why is text";
    if (who !== undefined && !(typeof who === "string" && WHO.includes(who))) {
      return `who decides is one of ${WHO.join(", ")}`;
    }
    for (const [field, value] of [
      ["no_basis", no_basis],
      ["unchallenged", unchallenged],
    ]) {
      if (value !== undefined && !isText(value)) {
        return `${field} needs a reason or text, not an empty value`;
      }
    }
    if (ops !== undefined) {
      const resolved = resolveOps(node.body, ops);
      if (!resolved.ok) {
        return resolved.atRisk === undefined
          ? resolved.reason
          : `${resolved.reason}:\n${resolved.atRisk.map((b) => `  | ${b.split("\n").join("\n  | ")}`).join("\n")}`;
      }
    }
    if (links !== undefined) {
      const bad = linksRule(map, id as string, links);
      if (bad !== undefined) return bad;
    }
    const given = [title, why, ops, who, no_basis, unchallenged, links];
    if (given.every((value) => value === undefined)) {
      return "a proposal changes the title, the why, the body, a link reason, who decides or a waiver";
    }
    return undefined;
  },
  apply(map, event) {
    const node = map.nodes.get(event.id as string);
    if (!node) return;
    const pending: Pending = {};
    if (typeof event.title === "string") pending.title = event.title;
    if (typeof event.why === "string") pending.why = event.why;
    if (event.ops !== undefined) {
      const resolved = resolveOps(node.body, event.ops);
      if (resolved.ok) {
        pending.ops = resolved.ops;
        pending.body = resolved.body;
      }
    }
    if (typeof event.who === "string") pending.who = event.who;
    if (typeof event.no_basis === "string") pending.noBasis = event.no_basis;
    if (typeof event.unchallenged === "string") pending.unchallenged = event.unchallenged;
    if (event.links !== undefined) pending.links = { ...(event.links as Record<string, string>) };
    node.pending = pending;
  },
};

registerEventType(proposed);
