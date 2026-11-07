// The neighbour lists of a card page and the explanations of its marks. See #ui-card-links,
// #map-trace and #map-links. Children and options show as tiles (#ui-subcards), so children get no list.
import type { Link, MapState, Node } from "../map/fold";
import { isHeld } from "../map/held";
import { marksOf } from "../map/marks";
import { pausedOf } from "../map/pause";
import { traceLines } from "../map/trace";
import { viewPath } from "./address";
import { markedReason } from "./diff";
import { escapeHtml } from "./html";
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

function link(id: string, text: string): string {
  return `<a href="${escapeHtml(viewPath(id))}">${text}</a>`;
}

/** What an evidence node says: a source's finding, an excerpt's words. */
function evidenceText(node: Node): string {
  if (node.kind === "source") return node.finding ?? "";
  if (node.kind === "excerpt") return node.quote?.words ?? "";
  return node.why;
}

function row(map: MapState, r: Row): string {
  const other = map.nodes.get(r.other);
  const title = other === undefined ? r.other : other.title;
  const detail =
    r.text !== undefined
      ? `<span data-part="evidence-text">${escapeHtml(r.text)}</span>`
      : r.next !== undefined && r.next !== r.reason
        ? `<span data-part="reason" data-pending-reason>${markedReason(r.reason, r.next)}</span>`
        : r.reason === ""
          ? ""
          : `<span data-part="reason">${renderLine(r.reason)}</span>`;
  return (
    `<li data-part="link-row"${r.held ? " data-held" : ""}>` +
    `<span data-part="link-title">${link(r.other, `<span data-part="id">#${escapeHtml(r.other)}</span>`)} ` +
    `${renderLine(title)}</span>` +
    (r.held ? `<span data-part="pending">pending</span>` : "") +
    detail +
    "</li>"
  );
}

function list(map: MapState, part: string, heading: string, rows: Row[]): string {
  if (rows.length === 0) return "";
  return (
    `<section data-part="${part}"><h2>${heading}</h2><ul>` +
    rows.map((r) => row(map, r)).join("") +
    "</ul></section>"
  );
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
function explanations(map: MapState, node: Node): string {
  const blocks: string[] = [];
  for (const l of fromLinks(map, node.id, "depends_on")) {
    const target = map.nodes.get(l.to);
    if (target === undefined) continue;
    const look = lookOf(map, target);
    const change = [...map.changes].reverse().find((c) => c.id === l.to);
    // An open target can have flagged nothing yet, so its reopen shows too.
    const reopened = change !== undefined && target.status !== "decided";
    if (!look.stale && !look.postponed && !reopened) continue;
    const says =
      change === undefined
        ? `${link(l.to, escapeHtml(`#${l.to}`))} reads ${look.stale ? "stale" : "postponed"}; it was not reopened directly. ` +
          link(l.to, "Trace the chain")
        : `${link(l.to, escapeHtml(`#${l.to}`))} reopened as ${escapeHtml(change.reason)}, ${escapeHtml(change.date)}` +
          (change.why.trim() === "" ? "" : `: ${renderLine(change.why)}`);
    blocks.push(`<li data-part="target-mark" data-target="${escapeHtml(l.to)}">${says}</li>`);
  }
  const traces = [...marksOf(map, node.id), ...pausedOf(map, node.id)].map(
    (mark) =>
      `<pre data-part="trace" data-mark="${mark.kind}">${escapeHtml(traceLines(mark).join("\n"))}</pre>`,
  );
  if (blocks.length === 0 && traces.length === 0) return "";
  return (
    `<section data-part="marks"><h2>Marks</h2>` +
    (blocks.length === 0 ? "" : `<ul>${blocks.join("")}</ul>`) +
    traces.join("") +
    "</section>"
  );
}

/** Every neighbour list of a card, with the explanations of its marks before the depends_on lists. */
export function renderLinks(map: MapState, node: Node): string {
  const parent: Row[] =
    node.parent === undefined
      ? []
      : [{ other: node.parent, reason: "", held: isHeld(map, node.id, node.parent) }];
  return (
    list(map, "refines", "Refines", parent) +
    list(
      map,
      "alternative-to",
      "Alternative to",
      fromLinks(map, node.id, "alternative_to").map((l) => out(map, l)),
    ) +
    list(
      map,
      "options",
      "Options",
      toLinks(map, node.id, "alternative_to").map((l) => into(map, l)),
    ) +
    list(
      map,
      "evidence",
      "Evidence",
      fromLinks(map, node.id, "supported_by").map((l) => out(map, l, evidenceText)),
    ) +
    explanations(map, node) +
    list(
      map,
      "depends-on",
      "Depends on",
      fromLinks(map, node.id, "depends_on").map((l) => out(map, l)),
    ) +
    list(
      map,
      "dependents",
      "Depend on this card",
      toLinks(map, node.id, "depends_on").map((l) => into(map, l)),
    ) +
    list(
      map,
      "cited-by",
      "Cited by",
      toLinks(map, node.id, "supported_by").map((l) => into(map, l)),
    )
  );
}
