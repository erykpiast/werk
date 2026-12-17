import { expect, test } from 'bun:test'
import { add, asideOf, event, fold, link } from './testkit.ts'

const kill = (fields: Record<string, unknown>) => event('map:kill-added', { id: 'x', ...fields })
const metric = { form: 'metric', source: 'billing', metric: 'churn', threshold: '5%', window: '30d', minSample: 100 }

test('a criterion of each form is added in order, with no state', () => {
  const card = fold(
    add('x'),
    kill(metric),
    kill({ form: 'manual', text: 'Run it by hand.' }),
    kill({ form: 'no-metric', reason: 'values', text: 'A matter of taste.' }),
    kill({ form: 'no-metric', reason: 'slow', text: 'Proxy.', reviewDate: '2027-01-01' }),
    kill({ form: 'revisit' }),
  ).cards.get('x')
  expect(card?.kills.map((k) => k.form)).toEqual(['metric', 'manual', 'no-metric', 'no-metric', 'revisit'])
  expect(card?.kills[0]).toMatchObject({ metric: 'churn', minSample: 100, state: null })
})

test('a form that lacks its words is refused with the command that works', () => {
  expect(asideOf(add('x'), kill({ form: 'metric', metric: 'churn' }))[0]).toContain('werk kill x --form metric --source')
  expect(asideOf(add('x'), kill({ ...metric, minSample: 0 }))[0]).toContain('minimum sample')
  expect(asideOf(add('x'), kill({ form: 'manual', text: ' ' }))[0]).toContain('werk kill x --form manual --text')
  expect(asideOf(add('x'), kill({ form: 'no-metric', text: 'words' }))[0]).toContain('werk kill x --form no-metric')
  expect(asideOf(add('x'), kill({ form: 'no-metric', reason: 'slow', text: 'words' }))[0]).toContain('review date')
  expect(asideOf(add('x'), kill({ form: 'guess' }))[0]).toContain('metric, manual, no-metric or revisit')
  expect(asideOf(kill({ form: 'revisit' }))[0]).toContain('no card #x')
})

test('a fallback must be an option of the card', () => {
  const option = add('o', { kind: 'option', parent: null })
  expect(fold(add('x'), option, link('o', 'x', 'alternative_to'), kill({ form: 'revisit', fallback: 'o' })).cards.get('x')?.kills[0]?.fallback).toBe(
    'o',
  )
  expect(asideOf(add('x'), option, kill({ form: 'revisit', fallback: 'o' }))[0]).toContain('not an option of #x')
})
