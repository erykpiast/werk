// The titles of the decided build-rule cards. See #agents-build-rule-titles.

/** The part of a folded card that the titles read. */
export type FoldedCard = {
  id: string;
  title: string;
  status: string;
  parent?: string;
  /** A ghost is a proposal that nobody accepted. */
  ghost?: boolean;
  removed?: boolean;
};

export type FoldedMap = { cards: FoldedCard[] };

export type RuleTitle = { id: string; title: string };

/** The top card of the build rules. */
export const HOW_ROOT = "how";

/**
 * Every decided card below the `how` root, at any depth, in map order.
 * An open or proposed card is left out; a decided card below an open one stays.
 */
export function buildRuleTitles(map: FoldedMap): RuleTitle[] {
  const live = map.cards.filter((card) => !card.ghost && !card.removed);
  const children = new Map<string, FoldedCard[]>();
  for (const card of live) {
    if (card.parent === undefined) continue;
    children.set(card.parent, [...(children.get(card.parent) ?? []), card]);
  }
  const titles: RuleTitle[] = [];
  const seen = new Set<string>([HOW_ROOT]);
  const visit = (id: string) => {
    for (const child of children.get(id) ?? []) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      if (child.status === "decided") titles.push({ id: child.id, title: child.title });
      visit(child.id);
    }
  };
  visit(HOW_ROOT);
  return titles;
}

/** The prompt section that lists the titles, or an empty string when there are none. */
export function formatBuildRuleTitles(titles: RuleTitle[]): string {
  if (titles.length === 0) return "";
  const lines = titles.map((rule) => `- #${rule.id} — ${rule.title}`);
  return [
    "## Build rules of this project",
    "",
    "Each line is the title of a decided card that says how this project is built. Follow every one. When your task touches a rule, read its card in full with `werk show <id>` before you act on it.",
    "",
    ...lines,
  ].join("\n");
}
