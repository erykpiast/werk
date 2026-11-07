// The thread of notes at the end of a card page. See #ui-card-page and #map-ghost-thread.
// A note renders with live references; a marker shows where a re-proposed id begins.
import type { MapState } from "../map/fold";
import { aboutEarlierWords, threadOf } from "../map/thread";
import { renderText } from "./text";

/** The notes of one id in log order, or nothing when the thread is empty. */
export function renderNotes(map: MapState, id: string): string {
  const items = threadOf(map, id);
  if (items.length === 0) return "";
  const body = items
    .map((item) =>
      item.kind === "marker"
        ? `<li data-part="marker">Proposed again from here; the notes above are about earlier words.</li>`
        : `<li data-part="note" data-by="${item.note.by}"${aboutEarlierWords(map, item.note) ? " data-earlier" : ""}>` +
          `<span data-part="note-by">${item.note.by === "agent" ? "Agent" : "You"}</span>` +
          `<div data-part="note-text">${renderText(map, item.note.text)}</div></li>`,
    )
    .join("");
  return `<section data-part="notes"><h2>Notes</h2><ul>${body}</ul></section>`;
}
