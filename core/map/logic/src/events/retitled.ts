import type { Retitled } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'
import { changeRefusal } from './words.ts'

const check: WriteCheck<Retitled> = (state, { id, title }) => {
  const refusal = changeRefusal(state, id, 'words')
  if (refusal) return refusal
  return typeof title === 'string' && title.trim() !== '' ? undefined : 'a card needs a title'
}

/** A retitle changes the words of an open or proto card with one event. */
export function registerRetitled(registry: FoldRegistry): void {
  registry.register<Retitled>(
    'map:retitled',
    (state, { id, title }) => {
      const card = state.cards.get(id)
      if (card) card.title = title
    },
    check,
  )
}
