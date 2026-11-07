// The neighbour lists of a card page and the explanations of its marks. See #ui-card-links,
// #map-trace and #map-links. Children and options show as tiles (#ui-subcards), so children get no list.
// The shared components draw the lists; this file picks the rows.
import { createElement, Fragment, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { type LinkRowProps, LinkSection } from "../../client/cards/link-row";
import { MarkSection, type TargetMark, type TraceBlock } from "../../client/cards/mark-explain";
import type { Link, MapState, Node } from "../map/fold";
import { isHeld } from "../map/held";
import { marksOf } from "../map/marks";
import { pausedOf } from "../map/pause";
import { traceLines } from "../map/trace";
import { viewPath } from "./address";
import { lookOf } from "./look";
import { renderLine } from "./text";

type Row = {
  other: string;
  reason: string;
  held: boolean;
  text?: string;
  /** A new reason that waits for the person's accept: the old one shows struck. */
  next?: string;
};

/** What an evidence node says: a source's finding, an excerpt's words. */
function evidenceText(node: Node): string {
  if (node.kind === "source") return node.finding ?? "";
  if (node.kind === "excerpt") return node.quote?.words ?? "";
  return node.why;
}

function row(map: MapState, r: Row): LinkRowProps {
  const other = map.nodes.get(r.other);
  const detail: LinkRowProps["detail"] =
    r.text !== undefined
      ? { kind: "evidence", text: r.text }
      : r.next !== undefined && r.next !== r.reason
        ? { kind: "pending", old: r.reason, next: r.next }
        : r.reason === ""
          ? undefined
          : { kind: "reason", html: renderLine(r.reason) };
  return {
    href: viewPath(r.other),
    id: r.other,
    titleHtml: renderLine(other === undefined ? r.other : other.title),
    held: r.held,
    ...(detail === undefined ? {} : { detail }),
  };
}

function list(map: MapState, part: string, heading: string, rows: Row[]): ReactElement | undefined {
  if (rows.length === 0) return undefined;
  return createElement(LinkSection, {
    key: part,
    part,
    heading,
    rows: rows.map((r) => row(map, r)),
  });
}

const fromLinks = (map: MapState, id: string, type: Link["type"]): Link[] =>
  map.links.filter((l) => l.type === type && l.from === id);
const toLinks = (map: MapState, id: string, type: Link["type"]): Link[] =>
  map.links.filter((l) => l.type === type && l.to === id);

const out = (map: MapState, l: Link, text?: (n: Node) => string): Row => {
  const node = map.nodes.get(l.to);
  const next = l.type === "depends_on" ? map.nodes.get(l.from)?.pending?.links?.[l.to] : undefined;
  return {
    other: l.to,
    reason: l.why,
    ...(next === undefined ? {} : { next }),
    held: isHeld(map, l.from, l.to),
    ...(text && node ? { text: text(node) } : {}),
  };
};
const into = (map: MapState, l: Link): Row => ({
  other: l.from,
  reason: l.why,
  held: isHeld(map, l.from, l.to),
});

/** The reopen behind each stale or postponed depends_on target, and the card's own marks. */
function explanations(map: MapState, node: Node): ReactElement | undefined {
  const targets: TargetMark[] = [];
  for (const l of fromLinks(map, node.id, "depends_on")) {
    const target = map.nodes.get(l.to);
    if (target === undefined) continue;
    const look = lookOf(map, target);
    const change = [...map.changes].reverse().find((c) => c.id === l.to);
    // An open target can have flagged nothing yet, so its reopen shows too.
    const reopened = change !== undefined && target.status !== "decided";
    if (!look.stale && !look.postponed && !reopened) continue;
    targets.push({
      id: l.to,
      href: viewPath(l.to),
      reads: look.stale ? "stale" : "postponed",
      ...(change === undefined
        ? {}
        : {
            change: {
              reason: change.reason,
              date: change.date,
              whyHtml: change.why.trim() === "" ? "" : renderLine(change.why),
            },
          }),
    });
  }
  const traces: TraceBlock[] = [...marksOf(map, node.id), ...pausedOf(map, node.id)].map(
    (mark) => ({
      kind: mark.kind,
      text: traceLines(mark).join("\n"),
    }),
  );
  if (targets.length === 0 && traces.length === 0) return undefined;
  return createElement(MarkSection, { key: "marks", targets, traces });
}

/** Every neighbour list of a card, with the explanations of its marks before the depends_on lists. */
export function linksElement(map: MapState, node: Node): ReactElement {
  const parent: Row[] =
    node.parent === undefined
      ? []
      : [{ other: node.parent, reason: "", held: isHeld(map, node.id, node.parent) }];
  return createElement(
    Fragment,
    null,
    list(map, "refines", "Refines", parent),
    list(
      map,
      "alternative-to",
      "Alternative to",
      fromLinks(map, node.id, "alternative_to").map((l) => out(map, l)),
    ),
    list(
      map,
      "options",
      "Options",
      toLinks(map, node.id, "alternative_to").map((l) => into(map, l)),
    ),
    list(
      map,
      "evidence",
      "Evidence",
      fromLinks(map, node.id, "supported_by").map((l) => out(map, l, evidenceText)),
    ),
    explanations(map, node),
    list(
      map,
      "depends-on",
      "Depends on",
      fromLinks(map, node.id, "depends_on").map((l) => out(map, l)),
    ),
    list(
      map,
      "dependents",
      "Depend on this card",
      toLinks(map, node.id, "depends_on").map((l) => into(map, l)),
    ),
    list(
      map,
      "cited-by",
      "Cited by",
      toLinks(map, node.id, "supported_by").map((l) => into(map, l)),
    ),
  );
}

export function renderLinks(map: MapState, node: Node): string {
  return renderToStaticMarkup(linksElement(map, node));
}
