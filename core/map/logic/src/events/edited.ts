import type { Edited } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'
import { oneOf, WHO } from '../state.ts'
import { changeRefusal } from './words.ts'

const WORDS = ['body', 'why'] as const
const SETTINGS = ['who', 'noBasis', 'unchallenged'] as const

const present = (event: Edited, names: readonly (keyof Edited)[]) => names.filter((name) => event[name] !== undefined)

const check: WriteCheck<Edited> = (state, event) => {
  const words = present(event, WORDS)
  const settings = present(event, SETTINGS)
  if (words.length === 0 && settings.length === 0) return 'an edit changes something: the body, the why, who decides or a waiver'
  if (words.length > 0 && settings.length > 0) return 'one edit changes words or settings, not both: make two calls'
  const refusal = changeRefusal(state, event.id, words.length > 0 ? 'words' : 'settings')
  if (refusal) return refusal
  if (event.who !== undefined && !oneOf(WHO, event.who)) return `who decides is you, me or prototype, not ${JSON.stringify(event.who)}`
  const bare = (['noBasis', 'unchallenged'] as const).find((name) => event[name] !== undefined && event[name]?.trim() === '')
  if (!bare) return undefined
  const flag = bare === 'noBasis' ? '--no-basis' : '--unchallenged'
  return `a waiver needs its reason as the value, so the form that works is: werk edit ${event.id} ${flag} "<the reason in words>"`
}

/** An edit changes the body or the why of an open or proto card, or sets who decides or a waiver, with one event. */
export function registerEdited(registry: FoldRegistry): void {
  registry.register<Edited>(
    'map:edited',
    (state, event) => {
      const card = state.cards.get(event.id)
      if (!card) return
      for (const name of ['body', 'why', 'noBasis', 'unchallenged'] as const) if (event[name] !== undefined) card[name] = event[name]
      if (event.who !== undefined) card.who = event.who
    },
    check,
  )
}
