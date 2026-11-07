// The decide check: the four facts a card needs to become decided. See #map-contract and #prin-gate.
// It reads the folded map and nothing else, so every verb and view sees the same answer.
import type { MapState, Node } from "./fold";
import { isStale } from "./marks";

export type Fact = "who" | "basis" | "option" | "kill";

/** One missing fact, with the commands that fix it. */
export type Missing = { fact: Fact; problem: string; fixes: string[] };

/** The ids a card stands on. A real card counts only real targets; a ghost counts held links too. */
export function basisOf(map: MapState, node: Node): string[] {
  const ids = node.parent === undefined ? [] : [node.parent];
  for (const link of map.links) {
    if (link.type !== "depends_on" || link.from !== node.id || ids.includes(link.to)) continue;
    if (node.ghost || map.nodes.get(link.to)?.ghost === false) ids.push(link.to);
  }
  return ids;
}

/** The state a basis card is in as one word: its status, or stale when a mark sits on a decided card. */
export function basisState(map: MapState, id: string): string {
  const status = map.nodes.get(id)?.status ?? "missing";
  return status === "decided" && isStale(map, id) ? "stale" : status;
}

function hasOption(map: MapState, id: string): boolean {
  return map.links.some(
    (link) =>
      link.type === "alternative_to" &&
      link.to === id &&
      map.nodes.get(link.from)?.kind === "option",
  );
}

/**
 * The rule that taking an option away from a decided card breaks, or undefined. A free change is
 * refused only when it takes a fact away: the card needs an option and this is its last one.
 */
export function lastOptionRule(map: MapState, card: string, option: string): string | undefined {
  const node = map.nodes.get(card);
  if (node?.status !== "decided" || node.who === "me" || node.who === "prototype") return undefined;
  if (node.unchallenged !== undefined) return undefined;
  const others = map.links.some(
    (link) =>
      link.type === "alternative_to" &&
      link.to === card &&
      link.from !== option &&
      map.nodes.get(link.from)?.kind === "option",
  );
  return others
    ? undefined
    : `#${card} is decided and #${option} is its last option: removing it would take away a fact the card had, so add another option first`;
}

/** The missing facts of a card, in the order a refusal lists them. Empty when it can be decided. */
export function decideCheck(map: MapState, id: string): Missing[] {
  const node = map.nodes.get(id);
  if (!node) return [];
  const missing: Missing[] = [];

  if (node.who === undefined) {
    missing.push({
      fact: "who",
      problem: "who decides is not set",
      fixes: [`werk who ${id} you|me|prototype`],
    });
  }

  const basis = basisOf(map, node);
  const state = (target: string) => basisState(map, target);
  const waiting = basis.filter((target) => state(target) !== "decided");
  if (waiting.length > 0) {
    missing.push({
      fact: "basis",
      problem: `the card waits: ${waiting.map((t) => `#${t} is ${state(t)}`).join(", ")}`,
      fixes: waiting.map((target) =>
        state(target) === "stale"
          ? `werk rederive ${target} --confirm <the depends_on targets of #${target}>`
          : `werk status ${target} decided`,
      ),
    });
  } else if (basis.length === 0 && node.noBasis === undefined) {
    missing.push({
      fact: "basis",
      problem: "the card has no basis",
      fixes: [`werk waive ${id} --fact basis --reason "..."`],
    });
  }

  if (node.who !== "me" && node.who !== "prototype") {
    if (!hasOption(map, id) && node.unchallenged === undefined) {
      missing.push({
        fact: "option",
        problem: "no option was weighed and no statement says that none was",
        fixes: [
          `werk add ${id}:opt0 --kind option --title "..." --why_not "..."`,
          `werk link ${id}:opt0 ${id} --type alternative_to`,
          `or: werk waive ${id} --fact option --reason "..."`,
        ],
      });
    }
  }

  if ((node.kill ?? []).length === 0) {
    missing.push({
      fact: "kill",
      problem: "no kill criterion is on record",
      fixes: [
        `werk kill ${id} --form metric --source "..." --metric "..." --threshold "..." --window "..." --min-sample N`,
        `or: werk kill ${id} --form manual --text "a test the author runs"`,
        `or: werk kill ${id} --form no-metric --reason unclear|cheap|slow|values|constraint --text "..." [--review-date YYYY-MM-DD]`,
        `or: werk kill ${id} --form revisit`,
      ],
    });
  }
  return missing;
}

/** The refusal text for a card with missing facts: one numbered entry per fact, each with its fixes. */
export function formatRefusal(id: string, missing: Missing[]): string {
  const lines = [`#${id} cannot be decided: ${missing.length} missing`];
  for (const [index, item] of missing.entries()) {
    lines.push(`${index + 1}. ${item.fact}: ${item.problem}`);
    for (const fix of item.fixes) lines.push(`   ${fix.startsWith("or: ") ? "" : "fix: "}${fix}`);
  }
  return lines.join("\n");
}
