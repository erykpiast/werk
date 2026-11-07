// Accepts one node or pending change and starts the reviewer when an amend marks cards.
// The accept verb and the accept button of the page both call it, so they commit the same events.
// See #agents-cli-propose, #ui-accept-btn and #map-review-start.
import { dirname } from "node:path";
import { planAccept } from "../map/accept";
import { staleMarks } from "../map/marks";
import type { MapStore } from "../map/store";
import { startReviewer } from "./reviewer";

export type Accepted = {
  /** The ids that the accept made real, or whose pending change it committed. */
  ids: string[];
  /** The cards that the accept marked stale as an amend, one entry for each mark. */
  marked: string[];
};

/** Writes the accept of the node, or returns the rule that refuses it. */
export function runAccept(store: MapStore, id: string): Accepted | string {
  const events = planAccept(store.read().map, id);
  if (typeof events === "string") return events;
  store.write(events);
  const { map } = store.read();
  const marked = staleMarks(map)
    .filter((mark) => mark.origin === id && mark.reason === "amended")
    .map((mark) => mark.card);
  if (marked.length > 0) {
    startReviewer({
      mapDir: store.dir,
      projectDir: dirname(store.dir),
      changed: id,
      marked: [...new Set(marked)],
      map: {
        cards: [...map.nodes.values()]
          .filter((node) => node.kind === "card")
          .map(({ id, title, status, parent, ghost }) => ({ id, title, status, parent, ghost })),
      },
    });
  }
  return { ids: [...new Set(events.map((e) => e.id as string))], marked };
}
