import { describe, expect, test } from 'bun:test'
import { BODY_CONTRACT, bodyFeedback, CODE, DECISIONS, OUTLINE_CONTRACT, outlineFeedback, REVIEW_CONTRACT } from './plan-prompts.ts'

describe('the prompts of the ticket step (#plan-tickets-outline)', () => {
  test('the outline writer gets the cards to cite, the stories, the answers file and every checked limit', () => {
    const p = OUTLINE_CONTRACT('/t/outline.json', '/s/answers.json', 'root', ['root', 'kid'], [1, 2])
    expect(p).toContain('Write the outline to /t/outline.json')
    expect(p).toContain('cited by at least one ticket: root, kid')
    expect(p).toContain('delivered by at least one ticket: 1, 2')
    expect(p).toContain('Write every such answer to /s/answers.json')
    expect(p).toContain('at most 6 tickets')
    expect(p).toContain('In a plan of 8 or more tickets')
  })

  test('a body writer writes only its own tickets, leaves an open question to the builder, and records no answer (#plan-tickets-answers)', () => {
    const p = BODY_CONTRACT('/t', ['03', '04'])
    expect(p).toContain('You write the bodies of tickets 03, 04 only.')
    expect(p).toContain('The builder of the ticket decides it')
    expect(p).not.toContain('answers')
    expect(p).toContain('at most 4000 characters')
  })

  test('the reviewer answers with conflicts by ticket number and changes no file (#plan-tickets-review)', () => {
    expect(REVIEW_CONTRACT).toContain('You change no file.')
    expect(REVIEW_CONTRACT).toContain('[{"tickets": [4, 11]')
  })

  test('feedback names each problem, by ticket for a body', () => {
    expect(outlineFeedback(['a chain of 7', '01.md: the touches check failed'])).toContain(
      '- a chain of 7\n- 01.md: the touches check failed',
    )
    expect(bodyFeedback(new Map([['02', ['no body file was written', 'too long']]]))).toContain(
      '- 02: no body file was written\n- 02: too long',
    )
  })

  test('the shared parts name their paths', () => {
    expect(CODE('/code')).toContain('checked out at /code.')
    expect(DECISIONS('/a.json', 'root')).toContain('"id": "root-<short-slug>"')
  })
})
