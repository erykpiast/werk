import { expect, test } from 'bun:test'
import { builderPrompt, type PromptInput } from './prompt.ts'

const base: PromptInput = {
  ticket: 'title: T\n\n## What to build\n\nx\n',
  stories: ['86. As a person, I want a fresh agent.'],
  cards: [
    {
      id: 'build-stateless',
      title: 'Each pass is fresh',
      why: 'A long context degrades.',
      body: 'No agent lives longer than one pass.',
      options: [{ title: 'One long session', whyNot: 'it keeps the failed attempt' }],
    },
  ],
  checks: ['test', 'lint'],
  pass: 1,
}

test('the first pass starts with the implement skill, the rules and a statement that nothing is done', () => {
  const text = builderPrompt(base)
  expect(text.startsWith('/implement the ticket below.')).toBe(true)
  expect(text).toContain('Do not weaken, skip, or delete a test')
  expect(text).toContain('you may not use AskUserQuestion')
  expect(text).toContain('pass 1 of at most 5')
  expect(text).toContain('Nothing has been done yet.')
  expect(text).toContain('Nothing has failed yet.')
})

test('the prompt holds the ticket, the story lines, each card with its rejected options and why each lost, and the checks', () => {
  const text = builderPrompt(base)
  expect(text).toContain('## What to build')
  expect(text).toContain('86. As a person, I want a fresh agent.')
  expect(text).toContain('### #build-stateless — Each pass is fresh')
  expect(text).toContain('why: A long context degrades.')
  expect(text).toContain('- One long session — rejected because it keeps the failed attempt')
  expect(text).toContain('- `make test`\n- `make lint`')
})

test('a later pass names the pass, points at the branch history and carries the last failure', () => {
  const text = builderPrompt({ ...base, pass: 2, failure: 'make test failed:\nexpected 1' })
  expect(text).toContain('pass 2 of at most 5')
  expect(text).not.toContain('Nothing has been done yet.')
  expect(text).toContain('read it with git')
  expect(text).toContain('## Last failure\n\nmake test failed:\nexpected 1')
  expect(text).not.toContain('Nothing has failed yet.')
})

test('a ticket with no story and no card says so, and a card with no body or option prints only its title and why', () => {
  const text = builderPrompt({ ...base, stories: [], cards: [] })
  expect(text).toContain('The ticket delivers no story.')
  expect(text).toContain('The ticket cites no card.')
  const bare = builderPrompt({ ...base, cards: [{ id: 'c', title: 'C', why: 'w', body: ' ', options: [] }] })
  expect(bare).toContain('### #c — C\nwhy: w\n\n## Checks')
})

test('the prompt names the range of ports of the builder tree, and says that a scratch werk works on a map of its own', () => {
  const text = builderPrompt({ ...base, ports: { first: 41000, last: 41099 } })
  expect(text).toContain('## Ports')
  expect(text).toContain('`$WERK_PORT_FIRST` to `$WERK_PORT_LAST`')
  expect(text).toContain('(41000 to 41099)')
  expect(text).toContain('scratch map of your own')
  expect(builderPrompt(base)).not.toContain('## Ports')
})
