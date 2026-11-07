// The rules a link must meet, shared by the link and unlink writes. See #map-links and #map-depends.
import type { LinkType, MapState, Node } from "./fold";
import { ancestors, checkParent } from "./tree";

export const LINK_TYPES: LinkType[] = ["refines", "depends_on", "supported_by", "alternative_to"];

/** The node kinds a link type joins, from end first. */
const ENDS: Record<LinkType, [Node["kind"], Node["kind"]]> = {
  refines: ["card", "card"],
  depends_on: ["card", "card"],
  supported_by: ["card", "source"],
  alternative_to: ["option", "card"],
};

export function isLinkType(value: unknown): value is LinkType {
  return typeof value === "string" && (LINK_TYPES as string[]).includes(value);
}

/** The rule broken by a link, or undefined. A relink of a held depends_on pair replaces its reason. */
export function checkLink(
  map: MapState,
  from: string,
  to: string,
  type: LinkType,
  why: string,
): string | undefined {
  const a = map.nodes.get(from);
  const b = map.nodes.get(to);
  if (!a) return `unknown node ${from}`;
  if (!b) return `unknown node ${to}`;
  for (const node of [a, b]) {
    if (node.kind === "excerpt") {
      return `#${node.id} is an excerpt: only the quote that made it links it`;
    }
    if (node.kind === "option" && !(type === "alternative_to" && node === a)) {
      return `an option takes exactly one alternative_to link and nothing else: #${node.id} is an option`;
    }
    if (node.kind === "source" && type !== "supported_by") {
      return `a source takes no parent and only supported_by links: #${node.id} is a source`;
    }
  }
  const [fromKind, toKind] = ENDS[type];
  if (a.kind !== fromKind || b.kind !== toKind) {
    return `a ${type} link goes from a ${fromKind} to a ${toKind}, not from a ${a.kind} to a ${b.kind}`;
  }
  if (from === to) return `a ${type} link cannot join #${from} to itself`;
  if (type === "refines") {
    if (a.id === "what" || a.id === "how") return `#${from} is a top card and refines no card`;
    return checkParent(map, from, to);
  }
  if (type === "alternative_to") {
    const taken = map.links.find((l) => l.type === type && l.from === from);
    if (taken) return `option #${from} is already an alternative to #${taken.to}`;
  }
  if (type === "depends_on") return checkDependsOn(map, from, to, why);
  return undefined;
}

function checkDependsOn(map: MapState, from: string, to: string, why: string): string | undefined {
  if (why.trim() === "") {
    return `a depends_on link needs a reason: say what #${from} takes from #${to} with --why "..."`;
  }
  if (ancestors(map, from).includes(to)) {
    return `#${to} is an ancestor of #${from}: the tree already records it, and a refines link says it`;
  }
  if (ancestors(map, to).includes(from)) {
    return `#${to} is a descendant of #${from}: the tree already records it, and a refines link says it`;
  }
  const same = map.links.find((l) => l.type === "depends_on" && l.from === from && l.to === to);
  if (same && map.nodes.get(from)?.ghost === false) {
    return `#${from} already depends on #${to}: a new reason on a real card is a proposal the person accepts: stage it with werk propose ${from} --why-${to} "..."`;
  }
  return undefined;
}
