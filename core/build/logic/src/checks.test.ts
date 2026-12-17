import { expect, test } from 'bun:test'
import { PRODUCTION_CHECKS, ticketChecks } from './checks.ts'

const ticket = (checks: string) => `title: T
cites:
blocked_by:
stories:
touches: a

## What to build

x

## Acceptance criteria

- [ ] y

## Checks
${checks}`

test('a ticket that lists make targets runs those targets in the order it lists them', () => {
  expect(ticketChecks(ticket('\n- `make lint`\n- `make test`\n'))).toEqual(['lint', 'test'])
})

test('a ticket that lists no check runs the five production checks', () => {
  expect(ticketChecks(ticket('\n'))).toEqual([...PRODUCTION_CHECKS])
  expect(PRODUCTION_CHECKS).toHaveLength(5)
  expect(ticketChecks('no ticket at all')).toEqual([...PRODUCTION_CHECKS])
})

test('a line that is not a make target is not a check', () => {
  expect(ticketChecks(ticket('\n- `bun test`\n- `make test`\n- make lint\n'))).toEqual(['test'])
})
