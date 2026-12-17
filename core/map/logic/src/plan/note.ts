import type { Plan } from '../events.ts'
import type { MapState, Note } from '../state.ts'
import { requireId } from './shared.ts'

/** A say adds one note to the thread of a node that is in the map, a ghost included. */
export function planNote(request: { id: string; text: string }): Plan {
  const id = requireId(request.id, 'a note')
  return { events: [{ type: 'map:noted', id, text: request.text }], lines: [`noted #${id}`] }
}

/** The notes of every thread, oldest first, from a start position, cut to a count. */
export function inboxNotes(state: MapState, since: number, count: number): Note[] {
  return state.notes.filter((note) => note.line >= since).slice(0, count)
}
