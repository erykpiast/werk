// web/next-offers.js decides which buttons the pane shows. A wrong rule shows a wrong button
// or none, and nothing throws, so it is pure code under the 90% gate. The lines come from
// real agent replies (#chat-next-shapes:src0).
import { describe, expect, test } from 'bun:test'
import { mapOffers, nextOffers } from '../web/next-offers.js'

describe('nextOffers (#chat-next-shapes)', () => {
  test('a quoted phrase after an asking word is one reply', () => {
    expect(nextOffers('Done.\n\nNext: say "merge it"')).toEqual(['merge it'])
    expect(nextOffers('**Next:** reply “build it” and I do it.\n')).toEqual(['build it'])
    expect(nextOffers('Next: tell me "sent". Then I start the log poller.')).toEqual(['sent'])
    expect(nextOffers('Next: Reply `apply the fix`, or tell me what the brief showed.')).toEqual(['apply the fix'])
    expect(nextOffers('Next: answer "grader Opus" or "grader Sonnet+advisor".')).toEqual(['grader Opus', 'grader Sonnet+advisor'])
  })

  test('a list joined by commas and "or" gives one reply per item', () => {
    expect(nextOffers('Next: reply "go, 1" or "go, 2".')).toEqual(['go, 1', 'go, 2'])
    expect(nextOffers('Next: reply with "cancel all 5", "cancel only the 2 Proximus", or a different list.')).toEqual([
      'cancel all 5',
      'cancel only the 2 Proximus',
    ])
    expect(nextOffers('Next: say "B", "A", or something else.')).toEqual(['B', 'A'])
    expect(nextOffers('Next: say 1, 2 or "decide". Then I show card 9.')).toEqual(['1', '2', 'decide'])
    expect(nextOffers('Next: reply `1` or `2`, and a subagent resolves the files.')).toEqual(['1', '2'])
  })

  test('the asking word may stand later in the line, after a clause', () => {
    expect(nextOffers('Next: send the test mail, then tell me "sent".')).toEqual(['sent'])
    expect(nextOffers('Next: click ✓ on #x, or say "next". Then I show card 7.')).toEqual(['next'])
    expect(nextOffers('Next: accept #pipe-grader-converge. Reply "v0 too" if v0 must build them.')).toEqual(['v0 too'])
    expect(nextOffers('Next: check the pane. Otherwise say "ask oracle" and I run it.')).toEqual(['ask oracle'])
    expect(nextOffers('Next: say "reword it" and I do that. Say "leave it" and you click ✓.')).toEqual(['reword it', 'leave it'])
  })

  test('once the line offers a reply, a quote after a later "or" is one more', () => {
    expect(nextOffers('Next: say "reopen vi-prop" to revisit it now, or "later" to keep it.')).toEqual(['reopen vi-prop', 'later'])
    expect(nextOffers('Next: say "discard" for option 1, or "decide".')).toEqual(['discard', 'decide'])
  })

  test('two or more bare numbers or letters after pick, choose or an asking word', () => {
    expect(nextOffers('Next: choose 1, 2 or 3 for the root exemption.')).toEqual(['1', '2', '3'])
    expect(nextOffers('Next: pick option A or B, and tell me the Slack channel.')).toEqual(['A', 'B'])
    expect(nextOffers('Next: click ✓ on the two ghosts, then reply A, B, or C.')).toEqual(['A', 'B', 'C'])
    expect(nextOffers('Next: answer 1A or 1B.')).toEqual(['1A', '1B'])
    expect(nextOffers('Next: tell me option 1 or 2.')).toEqual(['1', '2'])
  })

  test('the reply is read from the line where Next: stands, after other text', () => {
    expect(nextOffers('The tree is clean. Next: say "watch the PR" and I wait for CI.')).toEqual(['watch the PR'])
  })

  test('no reply: no Next: on the last line, or nothing that asks for a reply', () => {
    expect(nextOffers('Next: say "merge it"\n\nMore text.')).toEqual([])
    expect(nextOffers('Next: open the map.')).toEqual([])
    expect(nextOffers('')).toEqual([])
    expect(nextOffers(undefined)).toEqual([])
    expect(nextOffers('Next: tell me whether to delete the helper.')).toEqual([])
    expect(nextOffers('Next: reply with your three answers, for example "later, 3, run tip".')).toEqual([])
  })

  test('an asking word inside a clause, a quote after pick or choose, and a single bare item give nothing', () => {
    expect(nextOffers('Next: decide whether the title should say "paused" or "postponed".')).toEqual([])
    expect(nextOffers('Next: tell me if `#map-proposal` should say `--ops` in place of `--body`.')).toEqual([])
    expect(nextOffers('Next: restart the server. Pick "Opus" in a tab and check the pie.')).toEqual([])
    expect(nextOffers('Next: choose option C on #agents-build-rules.')).toEqual([])
    expect(nextOffers('Next: open "fit" to compare, or "+16 more".')).toEqual([])
  })

  test('a placeholder is no reply, and a repeated reply is one button', () => {
    expect(nextOffers('Next: reload and open a message that ends in `Next: reply "…"`.')).toEqual([])
    expect(nextOffers('Next: say "next" for the next card, or say "next" again.')).toEqual(['next'])
    expect(nextOffers('Next: reply **"go"** and I start.')).toEqual(['go'])
  })
})

describe('mapOffers (#chat-next-map-answer)', () => {
  const pairs = (op: string, ...ids: string[]) => ids.map((id) => ({ op, id }))

  test('an accept or remove at the start of a clause offers each card it names', () => {
    expect(mapOffers('Next: accept #chat-next-map-answer, or tell me which option.')).toEqual(pairs('accept', 'chat-next-map-answer'))
    expect(mapOffers('Next: accept #a, #b and #c, then remove #d.')).toEqual([...pairs('accept', 'a', 'b', 'c'), ...pairs('remove', 'd')])
    expect(mapOffers('**Next:** accept `#x` and #y:opt0.')).toEqual(pairs('accept', 'x', 'y:opt0'))
  })

  test('an operation inside a clause, or a line with no operation, offers nothing', () => {
    expect(mapOffers('Next: tell me whether to accept #x.')).toEqual([])
    expect(mapOffers('Next: say "go".')).toEqual([])
    expect(mapOffers('Next: accept #x.\n\nMore text.')).toEqual([])
    expect(mapOffers(undefined)).toEqual([])
  })
})
