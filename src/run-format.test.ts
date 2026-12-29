/** One format for each value of the run view. See #ui-board. */
import { describe, expect, test } from 'bun:test'
import {
  badge,
  banner,
  chips,
  clip,
  dot,
  dur,
  factCells,
  ico,
  many,
  models,
  money,
  note,
  NR,
  num,
  sec,
  stepLink,
  table,
  when,
} from '../web/run-format.js'

describe('values', () => {
  test('a value that no record holds is named, never shown as zero', () => {
    expect(when(undefined)).toBe(NR)
    expect(dur(undefined)).toBe(NR)
    expect(money(null)).toBe(NR)
    expect(models([])).toBe(NR)
  })

  test('times, money and counts have one form', () => {
    expect([dur(500), dur(5000), dur(65_000), dur(3_660_000), dur(0)]).toEqual(['0.5s', '5s', '1m 05s', '1h 01m', '0.1s'])
    expect(money(1234.5)).toBe('$1,234.50')
    expect(num(1234567)).toBe('1,234,567')
    expect(many(1, 'try', 'tries')).toBe('1 try')
    expect(many(2, 'step')).toBe('2 steps')
    const local = new Date(2026, 2, 1, 9, 5).toISOString()
    expect(when(local)).toBe('1 Mar 09:05')
  })

  test('one model shows its name, more show their families', () => {
    expect(models(['claude-opus-9-1[1m]'])).toBe('opus-9-1')
    expect(models(['claude-opus-9', 'claude-haiku-9', 'claude-opus-8'])).toBe('opus, haiku')
  })
})

describe('parts', () => {
  test('a step that no agent does says so', () => {
    const none = factCells({ sessions: 0, models: [] }, 'program')
    expect(none.match(/no agent/g)).toHaveLength(3)
    const agent = factCells({ sessions: 2, models: ['m'], cost: 3, start: '2026-03-01T00:00:00Z', ms: 1000 }, 'agent', { running: true })
    expect(agent).toContain('$3.00')
    expect(agent).toContain('running')
    expect(factCells({ sessions: 0, models: [] }, 'agent')).toContain('<b>0</b>')
    expect(factCells({ sessions: 0, models: [] }, 'agent').match(/no session/g)).toHaveLength(2)
  })

  test('states have one mark each', () => {
    expect(ico('you')).toContain('‖')
    expect(ico('wait')).toContain('s-wait sico"></span>')
    expect(dot('fail')).toContain('s-fail')
    expect(badge('you')).toContain('needs you')
    expect(banner('done', 'S', 'u', 'w')).toContain('<div class="since">w</div>')
  })

  test('a table without rows says so, and a row with a target takes the focus', () => {
    expect(table([{ h: 'A' }], [], 'Nothing.')).toContain('Nothing.')
    const html = table([{ h: 'A', w: 'wide' }], [{ cells: [1], attr: 'data-item="x"', on: true }])
    expect(html).toContain('<tr data-item="x" class="on" tabindex="0"><td class="wide">1</td></tr>')
  })

  test('the first chip is on until a person picks another', () => {
    expect(
      chips('k', [
        ['a', 'A', 1],
        ['b', 'B', 2],
      ]),
    ).toContain('chip on" data-filter="k" data-v="a"')
    expect(
      chips(
        'k',
        [
          ['a', 'A', 1],
          ['b', 'B', 2],
        ],
        'b',
      ),
    ).toContain('chip on" data-filter="k" data-v="b"')
  })

  test('small parts', () => {
    expect(sec('T', '')).toBe('')
    expect(sec('T', 'x')).toContain('<h4>T</h4>x')
    expect(note('n')).toBe('<div class="nt">n</div>')
    expect(clip('<x>')).toContain('&lt;x&gt;')
    expect(stepLink('val.run', 'go', 'h1')).toContain('data-nav="val.run" data-item="h1"')
  })
})
