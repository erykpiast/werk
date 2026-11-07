// The event that adds one kill criterion to a card. See #map-kill.
// A form that lacks its words is refused. The criteria keep the order they were recorded in.
import { type Criterion, type EventType, registerEventType } from "../fold";

const FORMS = ["metric", "manual", "no-metric", "revisit"];
export const REASONS = ["unclear", "cheap", "slow", "values", "constraint"];

/** The words each form needs, as event field then the flag that carries it. */
const NEEDS: Record<string, [field: string, flag: string][]> = {
  metric: [
    ["source", "--source"],
    ["metric", "--metric"],
    ["threshold", "--threshold"],
    ["window", "--window"],
    ["min_sample", "--min-sample"],
  ],
  manual: [["text", "--text"]],
  "no-metric": [
    ["reason", "--reason"],
    ["text", "--text"],
  ],
  revisit: [],
};

const WORD_NAMES: Record<string, string> = { min_sample: "minSample", review_date: "reviewDate" };

function word(event: Record<string, unknown>, field: string): string | undefined {
  const value = event[field];
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

export const killed: EventType = {
  type: "killed",
  check(map, event) {
    const { id, form, fallback } = event;
    if (typeof id !== "string" || id === "") return "a kill criterion needs a card id";
    const node = map.nodes.get(id);
    if (!node) return `unknown node ${id}`;
    if (node.kind !== "card") return `#${id} is not a card`;
    if (typeof form !== "string" || !FORMS.includes(form)) {
      return `a kill form is one of ${FORMS.join(", ")}`;
    }
    const lacking = (NEEDS[form] ?? []).filter(([field]) => word(event, field) === undefined);
    if (lacking.length > 0) {
      return `kill form ${form} needs ${lacking.map(([, flag]) => flag).join(", ")}`;
    }
    const reason = word(event, "reason");
    if (reason !== undefined && !REASONS.includes(reason)) {
      return `a reason is one of ${REASONS.join(", ")}`;
    }
    if (form === "no-metric" && reason === "slow" && word(event, "review_date") === undefined) {
      return "kill reason slow needs --review-date, the date to review the proxy";
    }
    if (fallback !== undefined) {
      const option = typeof fallback === "string" ? map.nodes.get(fallback) : undefined;
      const linked = map.links.some(
        (l) => l.type === "alternative_to" && l.from === fallback && l.to === id,
      );
      if (option?.kind !== "option" || !linked) {
        return `a fallback is a rejected option of #${id}, linked alternative_to it`;
      }
    }
    return undefined;
  },
  apply(map, event) {
    const node = map.nodes.get(event.id as string);
    if (!node) return;
    const words: Record<string, string> = {};
    for (const field of [
      "source",
      "metric",
      "threshold",
      "window",
      "min_sample",
      "text",
      "reason",
      "review_date",
    ]) {
      const value = word(event, field);
      if (value !== undefined) words[WORD_NAMES[field] ?? field] = value;
    }
    const criterion: Criterion = {
      form: event.form as Criterion["form"],
      words,
      state: "unmonitored",
    };
    if (typeof event.fallback === "string") criterion.fallback = event.fallback;
    node.kill = [...(node.kill ?? []), criterion];
  },
};

registerEventType(killed);
