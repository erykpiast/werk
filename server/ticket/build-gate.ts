// Whether a decided card may be built: the same scope walk that a plan runs before any agent starts,
// so the Build button and the plan always agree. See #ui-build-button and #plan-scope.
import type { MapState } from "../map/fold";
import { type DoneTicket, planScope } from "./plan-scope";

export type BuildBlocker = { id: string; title: string };

export type BuildGate = {
  /** True when the first tier of the plan scope holds no open and no proto card. */
  enabled: boolean;
  /** The open or proto first-tier cards that stop a plan. */
  blockers: BuildBlocker[];
};

/** The gate of a real decided card, and nothing for any other card. */
export function buildGate(
  map: MapState,
  done: DoneTicket[],
  versions: Map<string, number>,
  subtree: string,
): BuildGate | undefined {
  const node = map.nodes.get(subtree);
  if (node === undefined || node.kind !== "card" || node.ghost || node.status !== "decided") {
    return undefined;
  }
  const { blockers } = planScope(map, done, versions, subtree);
  return {
    enabled: blockers.length === 0,
    blockers: blockers.map((id) => ({ id, title: map.nodes.get(id)?.title ?? id })),
  };
}
