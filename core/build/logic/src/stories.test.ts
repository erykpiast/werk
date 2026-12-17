import { expect, test } from 'bun:test'
import { storyLines } from './stories.ts'

const spec = `# Spec

## User stories

1. As a person, I want one.
2. As a person, I want two,
   wrapped on a second line.
3. As an agent, I want three.

## Notes

4. not a story
`

test('the lines of the named stories come back with their wrapped lines', () => {
  expect(storyLines(spec, [2, 3])).toEqual(['2. As a person, I want two,', 'wrapped on a second line.', '3. As an agent, I want three.'])
  expect(storyLines(spec, [1])).toEqual(['1. As a person, I want one.'])
})

test('a number that the spec lacks gives no line, and a heading ends a story', () => {
  expect(storyLines(spec, [9])).toEqual([])
  expect(storyLines(spec, [3])).toEqual(['3. As an agent, I want three.'])
  expect(storyLines(spec, [])).toEqual([])
})
