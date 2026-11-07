// Which links of the map are held. See #map-ghost: a link with a ghost at either end is held,
// and it goes live by itself once both ends are real, so nothing here is stored.
import type { Link, MapState } from "./fold";

/** True when either end of the link is a ghost, or is gone from the map. */
export function isHeld(map: MapState, from: string, to: string): boolean {
  return map.nodes.get(from)?.ghost !== false || map.nodes.get(to)?.ghost !== false;
}

/** The links of the map that are held. */
export function heldLinks(map: MapState): Link[] {
  return map.links.filter((link) => isHeld(map, link.from, link.to));
}
