// The rule of a confirm: a stale card clears only when the list names every depends_on target
// whose link is older than the card's newest mark, and the card's basis holds. See #map-review-confirm.

import { basisState } from "./decide";
import type { MapState } from "./fold";
import { linkTime, marksOf } from "./marks";
import { failingBasis } from "./waiting";

/** The refusal of a confirm, or undefined when it clears the card. */
export function confirmRefusal(map: MapState, id: string, confirm: string[]): string | undefined {
  const node = map.nodes.get(id);
  if (!node) return `unknown node ${id}`;
  const marks = marksOf(map, id);
  if (marks.length === 0) return `#${id} carries no stale mark: there is nothing to confirm`;
  const newest = Math.max(...marks.map((mark) => mark.at));
  const links = map.links.filter(
    (link) =>
      link.type === "depends_on" && link.from === id && map.nodes.get(link.to)?.ghost === false,
  );
  const problems: string[] = [];
  const unknown = confirm.filter((target) => !links.some((link) => link.to === target));
  for (const target of unknown) {
    problems.push(`#${target} is not a depends_on target of #${id}: there is no link to read`);
  }
  const older = links.filter((link) => linkTime(node, link.at) < newest);
  for (const link of older) {
    if (confirm.includes(link.to)) continue;
    problems.push(`link not confirmed: #${id} -> #${link.to}: ${link.why}`);
  }
  for (const target of failingBasis(map, id)) {
    problems.push(`the basis does not hold: #${target} is ${basisState(map, target)}`);
  }
  if (problems.length === 0) return undefined;
  const listed = [
    ...older.map((link) => link.to),
    ...confirm.filter((target) => !unknown.includes(target) && !older.some((l) => l.to === target)),
  ];
  const lines = [
    `#${id} cannot be confirmed: ${problems.length} problem${problems.length === 1 ? "" : "s"}`,
  ];
  for (const [index, problem] of problems.entries()) lines.push(`${index + 1}. ${problem}`);
  lines.push(`   fix: werk rederive ${id} --confirm ${listed.join(",")}`);
  return lines.join("\n");
}
