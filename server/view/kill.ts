// The kill criteria of a card, one row each. See #ui-kill-rows and #map-kill.
// v0 watches no criterion, so every row shows its recorded state in the neutral look.
import type { Criterion, MapState, Node } from "../map/fold";
import { viewPath } from "./address";
import { escapeHtml } from "./html";
import { ring } from "./look";
import { renderLine } from "./text";

const TRIGGER: Record<Criterion["form"], string> = {
  metric: "metric",
  manual: "manual test",
  "no-metric": "no metric",
  revisit: "revisit any time",
};

const METRIC_FIELDS: [key: string, label: string][] = [
  ["source", "source"],
  ["metric", "metric"],
  ["threshold", "threshold"],
  ["window", "window"],
  ["minSample", "minimum sample"],
];

const field = (label: string, value: string) =>
  `<span data-part="field"><b>${label}</b> ${escapeHtml(value)}</span>`;

function words(criterion: Criterion): string {
  const w = criterion.words;
  if (criterion.form === "metric") {
    return METRIC_FIELDS.map(([key, label]) => field(label, w[key] ?? "")).join("");
  }
  if (criterion.form === "revisit") return "Revisit at any time.";
  const parts: string[] = [];
  if (w.text !== undefined) parts.push(escapeHtml(w.text));
  if (w.reason !== undefined) parts.push(field("reason", w.reason));
  if (w.reviewDate !== undefined) parts.push(field("review date", w.reviewDate));
  return parts.join(" ");
}

function row(map: MapState, criterion: Criterion): string {
  const fallback = criterion.fallback;
  const option = fallback === undefined ? undefined : map.nodes.get(fallback);
  const link =
    fallback === undefined
      ? ""
      : `<a data-part="fallback" href="${escapeHtml(viewPath(fallback))}">falls back to ${renderLine(option?.title ?? fallback)}</a>`;
  const detail = criterion.detail === undefined ? "" : ` ${escapeHtml(criterion.detail)}`;
  return (
    `<li data-part="kill-row" data-state="${criterion.state}">` +
    `<div data-line="1">${ring(criterion.state)}` +
    `<span data-part="state-chip">${criterion.state}</span>` +
    `<span data-part="trigger-chip">${TRIGGER[criterion.form]}</span>${link}</div>` +
    `<div data-line="2">${words(criterion)}${detail}</div></li>`
  );
}

/** The section after the hero, or nothing for a node that is not a card. */
export function renderKill(map: MapState, node: Node): string {
  if (node.kind !== "card" || node.ghost) return "";
  const rows = node.kill ?? [];
  const body =
    rows.length > 0
      ? rows.map((criterion) => row(map, criterion)).join("")
      : node.status === "decided"
        ? `<li data-part="kill-row" data-state="none"><div data-line="1">${ring("unchallenged")}` +
          `<span data-part="trigger-chip">no criterion</span></div>` +
          `<div data-line="2">Nothing marks when to revisit this decision.</div></li>`
        : `<li data-part="kill-row" data-state="suggested" data-dashed>` +
          `<div data-line="1"><span data-part="trigger-chip">suggested</span></div>` +
          `<div data-line="2">What must become true to change this decision? Record the answer as a kill criterion.</div></li>`;
  return `<section data-part="kill"><h2>Kill criteria</h2><ul>${body}</ul></section>`;
}
