// The kill criteria of a card, one row each, drawn by the shared component.
// See #ui-kill-rows and #map-kill. v0 watches no criterion, so a row shows its recorded state.
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { type KillRowProps, KillSection } from "../../client/cards/kill-row";
import type { Criterion, MapState, Node } from "../map/fold";
import { viewPath } from "./address";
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

/** The second line of a row: the criterion in plain words. */
function words(criterion: Criterion): Pick<KillRowProps, "text" | "fields"> {
  const w = criterion.words;
  if (criterion.form === "metric") {
    return { fields: METRIC_FIELDS.map(([key, label]) => ({ label, value: w[key] ?? "" })) };
  }
  if (criterion.form === "revisit") return { text: "Revisit at any time." };
  const fields: { label: string; value: string }[] = [];
  if (w.reason !== undefined) fields.push({ label: "reason", value: w.reason });
  if (w.reviewDate !== undefined) fields.push({ label: "review date", value: w.reviewDate });
  return { ...(w.text === undefined ? {} : { text: w.text }), fields };
}

function row(map: MapState, criterion: Criterion): KillRowProps {
  const fallback = criterion.fallback;
  const option = fallback === undefined ? undefined : map.nodes.get(fallback);
  return {
    state: criterion.state,
    ring: criterion.state,
    stateChip: criterion.state,
    trigger: TRIGGER[criterion.form],
    ...(fallback === undefined
      ? {}
      : {
          fallback: {
            href: viewPath(fallback),
            titleHtml: renderLine(option?.title ?? fallback),
            titleText: option?.title ?? fallback,
          },
        }),
    ...words(criterion),
    ...(criterion.detail === undefined ? {} : { detail: criterion.detail }),
  };
}

const NONE: KillRowProps = {
  state: "none",
  ring: "unchallenged",
  trigger: "no criterion",
  text: "Nothing marks when to revisit this decision.",
};

const SUGGESTED: KillRowProps = {
  state: "suggested",
  trigger: "no criterion",
  text: "No kill criterion is recorded yet.",
  dashed: true,
};

/** The section after the hero, or nothing for a node that is not a card. */
export function killElement(map: MapState, node: Node): ReactElement | undefined {
  if (node.kind !== "card" || node.ghost) return undefined;
  const criteria = node.kill ?? [];
  const rows =
    criteria.length > 0
      ? criteria.map((criterion) => row(map, criterion))
      : [node.status === "decided" ? NONE : SUGGESTED];
  return createElement(KillSection, { rows });
}

export function renderKill(map: MapState, node: Node): string {
  const element = killElement(map, node);
  return element === undefined ? "" : renderToStaticMarkup(element);
}
