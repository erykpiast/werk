import { expect, test } from 'bun:test'
import { checkOps, formatAtRisk, type Op, parseOps, splitBlocks } from './ops.ts'

test('a block is a run of lines between blank lines, and a code fence is one block', () => {
  expect(splitBlocks('one\ntwo\n\n\nthree\n')).toEqual(['one\ntwo', 'three'])
  expect(splitBlocks('a\n\n```\nx\n\ny\n```\n\nb')).toEqual(['a', '```\nx\n\ny\n```', 'b'])
  expect(splitBlocks('')).toEqual([])
})

test('ops that cover every block make the new body and the rows of the diff', () => {
  const ops: Op[] = [
    { tag: 'kept', old: 'one' },
    { tag: 'elaborated', old: 'two', new: 'two, said better' },
    { tag: 'removed', old: 'three' },
    { tag: 'new', new: 'four' },
  ]
  const checked = checkOps('one\n\ntwo\n\nthree', ops)
  expect(checked).toEqual({
    ok: true,
    body: 'one\n\ntwo, said better\n\nfour',
    rows: [
      { kind: 'kept', text: 'one' },
      { kind: 'elaborated', old: 'two', new: 'two, said better' },
      { kind: 'removed', old: 'three' },
      { kind: 'added', new: 'four' },
    ],
  })
})

test('a block that no op names is at risk, and two equal blocks need one op each', () => {
  expect(checkOps('one\n\ntwo', [{ tag: 'kept', old: 'one' }])).toEqual({ ok: false, atRisk: ['two'] })
  expect(checkOps('x\n\nx', [{ tag: 'kept', old: 'x' }])).toEqual({ ok: false, atRisk: ['x'] })
  expect(
    checkOps('x\n\nx', [
      { tag: 'kept', old: 'x' },
      { tag: 'removed', old: 'x' },
    ]).ok,
  ).toBe(true)
})

test('an old that quotes no real block is never trusted: it shows as a removal and an addition, and it covers nothing', () => {
  const checked = checkOps('one', [
    { tag: 'elaborated', old: 'wrong', new: 'right' },
    { tag: 'kept', old: 'one' },
  ])
  expect(checked).toMatchObject({
    ok: true,
    rows: [
      { kind: 'removed', old: 'wrong' },
      { kind: 'added', new: 'right' },
      { kind: 'kept', text: 'one' },
    ],
  })
  expect(checkOps('one', [{ tag: 'removed', old: 'wrong' }])).toEqual({ ok: false, atRisk: ['one'] })
  expect(
    checkOps('one', [
      { tag: 'kept', old: 'wrong' },
      { tag: 'kept', old: 'one' },
    ]),
  ).toMatchObject({ rows: [{ kind: 'added', new: 'wrong' }, { kind: 'kept' }] })
})

test('a body with no block takes only new blocks', () => {
  expect(
    checkOps('', [
      { tag: 'new', new: 'first' },
      { tag: 'new', new: 'second' },
    ]),
  ).toMatchObject({ ok: true, body: 'first\n\nsecond' })
})

test('the ops of a call are read from a JSON text or a list, and a malformed one says what is expected', () => {
  expect(parseOps('[{"tag":"new","new":"a"}]')).toEqual({ ok: true, ops: [{ tag: 'new', new: 'a' }] })
  expect(
    parseOps([
      { tag: 'kept', old: 'a' },
      { tag: 'removed', old: 'b' },
      { tag: 'elaborated', old: 'c', new: 'd' },
    ]).ok,
  ).toBe(true)
  for (const bad of [
    '{not json',
    '{}',
    [{ tag: 'bogus' }],
    [{ tag: 'kept' }],
    [{ tag: 'elaborated', old: 'a' }],
    [{ tag: 'new', new: ' ' }],
    [null],
  ]) {
    const parsed = parseOps(bad)
    expect(parsed.ok).toBe(false)
  }
  expect(parseOps([{ tag: 'bogus' }])).toEqual({ ok: false, error: 'op 1 has the tag "bogus": a tag is kept, elaborated, new or removed' })
})

test('the refusal lists each block at risk', () => {
  const text = formatAtRisk('x', ['alpha', 'beta'])
  expect(text).toContain('leave out 2 blocks')
  expect(text).toContain('- "alpha"')
  expect(text).toContain('- "beta"')
  expect(formatAtRisk('x', ['a'])).toContain('leave out 1 block of')
})
