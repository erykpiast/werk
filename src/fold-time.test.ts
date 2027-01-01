import { describe, expect, test } from 'bun:test'
import { appendFileSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fold } from './fold.ts'
import { COMPACT_STEP, compactFoldFile, foldLog, foldTimes, foldUnchanged } from './fold-time.ts'
import { append, readEvents } from './log.ts'
import { paths } from './project.ts'

const scratch = () => join(mkdtempSync(join(tmpdir(), 'werk-foldtime-')), 'nested', 'fold-times.jsonl')

describe('fold times', () => {
  test('the file sits beside the scratch log, never in the repository', () => {
    expect(paths.foldTimes.startsWith(join(paths.log, '..'))).toBe(true)
  })

  test('a timed read returns the same graph as a plain fold of the log', () => {
    append('node.added', { id: 'ft-a', kind: 'card', title: 'A', status: 'open' })
    const g = foldLog('test', scratch())
    expect([...g.nodes.keys()]).toEqual([...fold(readEvents()).nodes.keys()])
  })

  test('a timed read appends one line: the log size, the time, and the read', () => {
    const path = scratch()
    foldLog('werk show', path)
    foldLog('/api/graph', path)
    const rows = foldTimes(readFileSync(path, 'utf8'))
    expect(rows.map((r) => r.via)).toEqual(['werk show', '/api/graph'])
    expect(rows[0].events).toBe(readEvents().length)
    expect(rows[0].ms).toBeGreaterThanOrEqual(0)
  })

  test('a repeated read of an unchanged log folds once, and records once', () => {
    const path = scratch()
    append('node.added', { id: 'ft-poll', kind: 'card', title: 'Poll', status: 'open' })
    const first = foldUnchanged('poll', path)
    expect(foldUnchanged('poll', path)).toBe(first)
    expect(foldTimes(readFileSync(path, 'utf8'))).toHaveLength(1)
  })

  test('a repeated read sees a change to the log', () => {
    const path = scratch()
    foldUnchanged('poll', path)
    append('node.added', { id: 'ft-later', kind: 'card', title: 'Later', status: 'open' })
    expect(foldUnchanged('poll', path).nodes.has('ft-later')).toBe(true)
  })

  test('a read still returns its graph when the time cannot be written', () => {
    const dir = mkdtempSync(join(tmpdir(), 'werk-foldtime-'))
    const blocker = join(dir, 'file')
    writeFileSync(blocker, '')
    expect(foldLog('test', join(blocker, 'fold-times.jsonl')).nodes).toBeDefined()
  })

  test('parsing skips a cut-off line and a line that is not a fold time', () => {
    const text = [
      '{"at":"2026-10-01T00:00:00Z","events":10,"ms":1.5,"via":"a"}',
      '{"at":"2026-10-01T00:00:01Z","events":',
      '{"at":"2026-10-01T00:00:02Z","ms":"x","events":3}',
      '{"at":"2026-10-01T00:00:03Z","events":12,"ms":2}',
    ].join('\n')
    expect(foldTimes(text)).toEqual([
      { at: '2026-10-01T00:00:00Z', events: 10, ms: 1.5, via: 'a' },
      { at: '2026-10-01T00:00:03Z', events: 12, ms: 2, via: '' },
    ])
  })

  test('parsing keeps only the lines from the given time on', () => {
    const text = '{"at":"2026-10-01T00:00:00Z","events":1,"ms":1}\n{"at":"2026-10-08T00:00:00Z","events":2,"ms":1}'
    expect(foldTimes(text, Date.parse('2026-10-05T00:00:00Z')).map((r) => r.events)).toEqual([2])
  })

  const old = '{"at":"2026-10-01T09:00:00.000Z","events":1,"ms":1,"via":"a"}\n'
  const fileWith = (text: string) => {
    const path = join(mkdtempSync(join(tmpdir(), 'werk-foldtime-')), 'fold-times.jsonl')
    writeFileSync(path, text)
    return path
  }

  test('a timed read that takes the file past the step compacts it', () => {
    const path = fileWith(old.repeat(Math.floor((COMPACT_STEP - 1) / old.length)))
    foldLog('grown', path)
    const rows = foldTimes(readFileSync(path, 'utf8'))
    expect(rows.map((r) => r.via)).toEqual(['summary', 'grown'])
    expect(readdirSync(dirname(path))).toEqual(['fold-times.jsonl'])
  })

  test('a line that arrives during a compaction is not lost', () => {
    const path = fileWith(`${old}{"cut`)
    compactFoldFile(path, (text) => {
      appendFileSync(path, ' off"}\nlate\n')
      return text.toUpperCase()
    })
    expect(readFileSync(path, 'utf8')).toBe(`${old.toUpperCase()}{"cut off"}\nlate\n`)
  })

  test('a compaction leaves a file that another process replaced meanwhile', () => {
    const path = fileWith(old)
    compactFoldFile(path, () => {
      writeFileSync(`${path}.other`, 'theirs\n')
      renameSync(`${path}.other`, path)
      return 'mine\n'
    })
    expect(readFileSync(path, 'utf8')).toBe('theirs\n')
  })
})
