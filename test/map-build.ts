// Builds a folded map from events for the unit tests of the map's pure files.
// Every event type the helpers use is registered again on each build.
import { accepted } from "../server/map/events/accepted";
import { added } from "../server/map/events/added";
import { killed } from "../server/map/events/killed";
import { linked } from "../server/map/events/linked";
import { rederived } from "../server/map/events/rederived";
import { reopened } from "../server/map/events/reopened";
import { rootAdded } from "../server/map/events/root-added";
import { statusSet } from "../server/map/events/status-set";
import { unlinked } from "../server/map/events/unlinked";
import { whoSet } from "../server/map/events/who-set";
import {
  applyEvent,
  type Event,
  emptyMap,
  type MapState,
  registerEventType,
} from "../server/map/fold";

const TYPES = [
  accepted,
  added,
  killed,
  linked,
  rederived,
  reopened,
  rootAdded,
  statusSet,
  unlinked,
  whoSet,
];

/** Applies events in order to a map; a refusal throws with its rule. */
export function applyAll(map: MapState, events: Event[]): MapState {
  for (const event of events) {
    const rule = applyEvent(map, event);
    if (rule !== undefined) throw new Error(rule);
  }
  return map;
}

/** A map that holds the top card `what` and the events applied after it. */
export function buildMap(events: Event[] = []): MapState {
  // Another test file in the same process may have cleared the registry.
  for (const type of TYPES) registerEventType(type);
  return applyAll(emptyMap(), [
    { type: "root_added", id: "what", title: "W", why: "w" },
    ...events,
  ]);
}

/** A real open card: added and accepted. */
export function openCard(id: string, parent = "what"): Event[] {
  return [
    { type: "added", id, kind: "card", title: id.toUpperCase(), why: "w", parent },
    { type: "accepted", id },
  ];
}

/** A real decided card: who me, a revisit criterion, then the decide check. */
export function decidedCard(id: string, parent = "what"): Event[] {
  return [
    ...openCard(id, parent),
    { type: "who_set", id, who: "me" },
    { type: "killed", id, form: "revisit" },
    { type: "status_set", id, status: "decided" },
  ];
}

export const dependsOn = (from: string, to: string, why = `${from} takes ${to}`): Event => ({
  type: "linked",
  from,
  to,
  link: "depends_on",
  why,
});

export const reopen = (
  id: string,
  reason = "invalidated",
  why = "",
  date = "2026-11-07",
): Event => ({
  type: "reopened",
  id,
  reason,
  why,
  date,
});

export const decideAgain = (id: string): Event => ({ type: "status_set", id, status: "decided" });
export const confirm = (id: string, ids: string[]): Event => ({
  type: "rederived",
  id,
  confirm: ids,
});
