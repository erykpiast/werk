// The thread of notes under a card id, with the markers where the id was proposed again.
// See #map-ghost-thread.
import type { MapState, Note } from "./fold";

/** True when the id was proposed again after the note, so the note was about earlier words. */
export function aboutEarlierWords(map: MapState, note: Note): boolean {
  return map.markers.some((marker) => marker.id === note.id && marker.seq > note.seq);
}

export type ThreadItem = { kind: "note"; note: Note } | { kind: "marker"; seq: number };

/** The notes and markers of one id in log order. */
export function threadOf(map: MapState, id: string): ThreadItem[] {
  const items: ThreadItem[] = [
    ...map.notes
      .filter((note) => note.id === id)
      .map((note): ThreadItem => ({ kind: "note", note })),
    ...map.markers
      .filter((marker) => marker.id === id)
      .map((marker): ThreadItem => ({ kind: "marker", seq: marker.seq })),
  ];
  const seqOf = (item: ThreadItem) => (item.kind === "note" ? item.note.seq : item.seq);
  return items.sort((a, b) => seqOf(a) - seqOf(b));
}
