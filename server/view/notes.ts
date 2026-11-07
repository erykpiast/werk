// The thread of notes at the end of a card page. See #ui-card-page and #map-ghost-thread.
// A note renders with live references; a marker shows where a re-proposed id begins.
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { type NoteItem, NoteSection } from "../../client/cards/note-thread";
import type { MapState } from "../map/fold";
import { aboutEarlierWords, threadOf } from "../map/thread";
import { renderText } from "./text";

/** The notes of one id in log order, or nothing when the thread is empty. */
export function notesElement(map: MapState, id: string): ReactElement | undefined {
  const items: NoteItem[] = threadOf(map, id).map((item) =>
    item.kind === "marker"
      ? { kind: "marker" }
      : {
          kind: "note",
          by: item.note.by,
          earlier: aboutEarlierWords(map, item.note),
          html: renderText(map, item.note.text),
        },
  );
  return items.length === 0 ? undefined : createElement(NoteSection, { items });
}

export function renderNotes(map: MapState, id: string): string {
  const element = notesElement(map, id);
  return element === undefined ? "" : renderToStaticMarkup(element);
}
