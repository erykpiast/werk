import type { Noted } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'

const check: WriteCheck<Noted> = (state, { id, text }) => {
  if (typeof text !== 'string' || text.trim() === '') return 'a note needs words'
  return state.cards.has(id) ? undefined : `no node #${id} in the map: a note goes on a node that is there`
}

/** A note joins the thread of its id. The log position and the actor come from the line itself. */
export function registerNoted(registry: FoldRegistry): void {
  registry.register<Noted>(
    'map:noted',
    (state, event) => {
      state.notes.push({ id: event.id, text: event.text, actor: event.actor, line: state.line, earlier: false })
    },
    check,
  )
}
