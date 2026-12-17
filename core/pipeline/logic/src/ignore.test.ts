import { expect, test } from 'bun:test'
import { DETAIL_RULES, missingIgnoreRules } from './ignore.ts'

test('an empty ignore file gets every detail rule', () => {
  expect(missingIgnoreRules('', 'pipeline.jsonl')).toEqual(DETAIL_RULES)
})

test('a file that ignores everything also gets a line that keeps the pipeline log', () => {
  expect(missingIgnoreRules('*\n!log.jsonl\n', 'pipeline.jsonl')).toEqual([...DETAIL_RULES, '!pipeline.jsonl'])
})

test('a rule the file holds already is not added again', () => {
  const current = `*\n!pipeline.jsonl\n${DETAIL_RULES.join('\n')}\n`
  expect(missingIgnoreRules(current, 'pipeline.jsonl')).toEqual([])
  expect(missingIgnoreRules('  /checks/  \n', 'pipeline.jsonl')).toEqual(DETAIL_RULES.filter((rule) => rule !== '/checks/'))
})
