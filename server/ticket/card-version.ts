// The version of a card: the log line of its latest change that counts, 0 when none does.
// A new title, why or body, a status change, a removal, a stale mark and a depends_on edge added
// or removed count. A note does not. See #plan-ticket-set-checks and #plan-ticket-watch.
import { applyEvent, emptyMap, type MapState, parseLine } from "../map/fold";
import { staleMarks } from "../map/marks";

type Snapshot = {
  title: string;
  why: string;
  body: string;
  status: string;
  ghost: boolean;
  /** The depends_on targets, sorted and joined. */
  needs: string;
  /** The origin and tick of each stale mark, sorted and joined. */
  marks: string;
};

/** A removed card has no node, so a removal and a restore each differ from the card it leaves. */
const OUT = "out";

function snapshots(map: MapState, marks: Map<string, string>): Map<string, Snapshot | typeof OUT> {
  const needs = new Map<string, string[]>();
  for (const link of map.links) {
    if (link.type === "depends_on")
      needs.set(link.from, [...(needs.get(link.from) ?? []), link.to]);
  }
  const out = new Map<string, Snapshot | typeof OUT>();
  for (const node of map.nodes.values()) {
    out.set(node.id, {
      title: node.title,
      why: node.why,
      body: node.body,
      status: node.status,
      ghost: node.ghost,
      needs: (needs.get(node.id) ?? []).sort().join(","),
      marks: marks.get(node.id) ?? "",
    });
  }
  for (const id of map.outBy.keys()) out.set(id, OUT);
  return out;
}

function markKeys(map: MapState): Map<string, string> {
  const byCard = new Map<string, string[]>();
  for (const mark of staleMarks(map)) {
    byCard.set(mark.card, [...(byCard.get(mark.card) ?? []), `${mark.origin}@${mark.at}`]);
  }
  return new Map([...byCard].map(([card, keys]) => [card, keys.sort().join(",")]));
}

function same(a: Snapshot | typeof OUT | undefined, b: Snapshot | typeof OUT | undefined): boolean {
  if (a === OUT || b === OUT || a === undefined || b === undefined) return a === b;
  return (
    a.title === b.title &&
    a.why === b.why &&
    a.body === b.body &&
    a.status === b.status &&
    a.ghost === b.ghost &&
    a.needs === b.needs &&
    a.marks === b.marks
  );
}

/**
 * The version of every node of the decision log, by id. A node the log never held, or never
 * changed in a way that counts, is absent: its version is 0. The event types must be loaded.
 */
export function cardVersions(logText: string): Map<string, number> {
  const map = emptyMap();
  const versions = new Map<string, number>();
  let marks = new Map<string, string>();
  let clock = map.clock;
  let before = snapshots(map, marks);
  for (const [index, raw] of logText.split("\n").entries()) {
    if (raw.trim() === "") continue;
    const event = parseLine(raw);
    if (typeof event === "string") continue;
    if (applyEvent(map, event, index + 1) !== undefined) continue;
    if (event.type === "noted") continue;
    if (map.clock !== clock || event.type === "removed" || event.type === "restored") {
      clock = map.clock;
      marks = markKeys(map);
    }
    const after = snapshots(map, marks);
    for (const [id, snapshot] of after) {
      if (!same(before.get(id), snapshot)) versions.set(id, index + 1);
    }
    before = after;
  }
  return versions;
}

/** The version of one card, or 0 when the log holds no change of it that counts. */
export function versionOf(versions: Map<string, number>, id: string): number {
  return versions.get(id) ?? 0;
}
