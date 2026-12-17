import type { KillAdded } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'
import { KILL_FORMS, KILL_REASONS, oneOf } from '../state.ts'

const blank = (value: unknown) => typeof value !== 'string' || value.trim() === ''

/** The words each form needs, and the command that works for it. */
const WORDS = {
  metric: {
    need: (e: KillAdded) =>
      blank(e.source) || blank(e.metric) || blank(e.threshold) || blank(e.window) || !(Number.isInteger(e.minSample) && e.minSample > 0),
    form: (id: string) =>
      `werk kill ${id} --form metric --source "<data source>" --metric "<metric>" --threshold "<threshold>" --window "<time window>" --min-sample <n>`,
    says: 'a metric criterion needs a data source, a metric, a threshold, a time window and a minimum sample of one or more',
  },
  manual: {
    need: (e: KillAdded) => blank(e.text),
    form: (id: string) => `werk kill ${id} --form manual --text "<the test the author runs>"`,
    says: 'a manual criterion needs the text of the test',
  },
  'no-metric': {
    need: (e: KillAdded) =>
      !oneOf(KILL_REASONS, e.reason) || blank(e.text) || (e.reason === 'slow' && !/^\d{4}-\d{2}-\d{2}$/.test(e.reviewDate ?? '')),
    form: (id: string) =>
      `werk kill ${id} --form no-metric --reason unclear|cheap|slow|values|constraint --text "<the reason in words>" [--review-date YYYY-MM-DD, needed for slow]`,
    says: 'a no-metric criterion needs a reason (unclear, cheap, slow, values or constraint) and its words, and a slow one also needs a review date',
  },
  revisit: { need: () => false, form: (id: string) => `werk kill ${id} --form revisit`, says: '' },
} as const

const check: WriteCheck<KillAdded> = (state, event) => {
  const card = state.cards.get(event.id)
  if (card?.kind !== 'card') return `no card #${event.id} in the map`
  if (!oneOf(KILL_FORMS, event.form)) return `a kill criterion is in the form metric, manual, no-metric or revisit, not ${JSON.stringify(event.form)}`
  const words = WORDS[event.form]
  if (words.need(event)) return `${words.says}: ${words.form(event.id)}`
  if (event.fallback) {
    const link = state.links.find((l) => l.type === 'alternative_to' && l.from === event.fallback && l.to === event.id)
    if (!link) return `#${event.fallback} is not an option of #${event.id}: a fallback is one of its rejected options`
  }
  return undefined
}

/** A kill criterion is added to the end of the card's list. It is free on a decided card. */
export function registerKillAdded(registry: FoldRegistry): void {
  registry.register<KillAdded>(
    'map:kill-added',
    (state, event) => {
      state.cards.get(event.id)?.kills.push({
        form: event.form,
        source: event.source ?? '',
        metric: event.metric ?? '',
        threshold: event.threshold ?? '',
        window: event.window ?? '',
        minSample: event.minSample ?? 0,
        text: event.text ?? '',
        reason: event.reason ?? '',
        reviewDate: event.reviewDate ?? '',
        fallback: event.fallback ?? '',
        state: null,
        detail: '',
      })
    },
    check,
  )
}
