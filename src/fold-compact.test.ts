import { describe, expect, test } from 'bun:test'
import { compactFoldTimes, parseFoldTime } from './fold-compact.ts'

const row = (at: string, ms: number, events = 10) => JSON.stringify({ at, events, ms, via: 'a' })
const now = Date.parse('2026-10-02T12:30:00.000Z')
const rows = (text: string) => compactFoldTimes(text, now).split('\n').filter(Boolean)

describe('fold time compaction', () => {
  test('the folds of one past hour become one summary', () => {
    const text = [30, 10, 20, 40].map((ms, i) => row(`2026-10-01T09:0${i}:00.000Z`, ms, 100 + i)).join('\n')
    expect(rows(text).map(parseFoldTime)).toEqual([
      { at: '2026-10-01T09:00:00.000Z', events: 101, ms: 20, via: 'summary', n: 4, p95: 40, max: 40 },
    ])
  })

  test('each hour has its own summary', () => {
    const text = [row('2026-10-01T09:59:59.000Z', 1), row('2026-10-01T10:00:00.000Z', 2)].join('\n')
    expect(rows(text).map((l) => parseFoldTime(l)?.ms)).toEqual([1, 2])
  })

  test('a slow fold keeps its full line and is not part of the summary', () => {
    const slow = row('2026-10-01T09:01:00.000Z', 251)
    const out = rows([row('2026-10-01T09:00:00.000Z', 250), slow, row('2026-10-01T09:02:00.000Z', 250)].join('\n'))
    expect(out).toContain(slow)
    expect(parseFoldTime(out[0] ?? '')).toMatchObject({ n: 2, max: 250 })
  })

  test('the folds of the current hour keep their full lines', () => {
    const text = [row('2026-10-02T12:00:00.000Z', 1), row('2026-10-02T12:29:00.000Z', 2)].join('\n')
    expect(rows(text)).toEqual(text.split('\n'))
  })

  test('a line that cannot be read stays as it is', () => {
    const lines = ['{"at":"2026-10-01T09:00:00.000Z","lines":5,"ms":3}', '{"at":', row('no time', 3)]
    expect(rows(lines.join('\n'))).toEqual(lines)
  })

  test('a second compaction changes nothing', () => {
    const once = compactFoldTimes([row('2026-10-01T09:00:00.000Z', 1), row('2026-10-01T09:01:00.000Z', 3)].join('\n'), now)
    expect(compactFoldTimes(once, now)).toBe(once)
  })

  test('no text gives no text', () => {
    expect(compactFoldTimes('', now)).toBe('')
    expect(parseFoldTime('null')).toBeUndefined()
  })
})
