import { expect, test } from 'bun:test'
import { specStories } from './spec.ts'

test('the stories are the numbered lines of the user stories section', () => {
  const spec =
    '# Spec\n\n1. not a story\n\n## User stories\n\n1. As a person, I want a.\n2. As a person, I want b.\n\n## Decisions\n\n3. a decision\n'
  expect(specStories(spec)).toEqual([1, 2])
})

test('a spec with no such section counts every numbered line, once each and in order', () => {
  expect(specStories('2. b\n1. a\n2. b again\ntext\n')).toEqual([1, 2])
})

test('a spec with no numbered line has no story', () => {
  expect(specStories('# Spec\n\nText.\n')).toEqual([])
})
