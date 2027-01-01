// #chat-subagent-logs: which subagent runs a conversation has, which run, and why one has no log.
import { describe, expect, test } from 'bun:test'
import { NO_LINE_YET, NO_LOG_LOST, NO_LOG_NESTED, NO_LOG_OLD, type SubLine, subagentRuns } from './subagent-runs.ts'

const at = (i: number) => new Date(Date.UTC(2026, 11, 26, 10, 0, i)).toISOString()
const call = (i: number, description: string, toolUse?: string, extra: object = {}) => ({
  at: at(i),
  from: 'tool',
  text: `Agent ${description}`,
  ...(toolUse ? { toolUse } : {}),
  ...extra,
})
const line = (i: number, parent: string, name: string, from: string, text: string): SubLine => ({ at: at(i), parent, name, from, text })

const runs = (input: Partial<Parameters<typeof subagentRuns>[0]>) =>
  subagentRuns({ chat: [], records: [], running: [], recordsSince: at(0), ...input })
const byId = (list: ReturnType<typeof subagentRuns>) => Object.fromEntries(list.map((r) => [r.id, r]))

describe('the runs of a conversation', () => {
  test('a call with kept lines is a run with its topic, its slug and its last time', () => {
    const [run] = runs({
      chat: [
        { at: at(1), from: 'agent', text: '[t2 retries] On it.', topic: { id: 't2', slug: 'retries' } },
        call(2, '[t2] count', 'a', { topic: { id: 't2' } }),
      ],
      records: [line(3, 'a', '[t2] count', 'tool', 'Bash ls'), line(4, 'a', '[t2] count', 'result', 'two files')],
    })
    expect(run!).toMatchObject({ id: 'a', description: '[t2] count', topic: { id: 't2', slug: 'retries' }, running: false, lastAt: at(4) })
    expect(run!.lines).toHaveLength(2)
    expect(run!.noLog).toBeUndefined()
    expect(run!.parent).toBeUndefined()
  })

  test('a line that is no call makes no run', () => {
    expect(
      runs({
        chat: [
          { at: at(1), from: 'tool', text: 'Bash ls' },
          { at: at(2), from: 'agent', text: 'Agent smith' },
        ],
      }),
    ).toEqual([])
  })

  test('the latest run of a running description runs, and an older one is done', () => {
    const got = byId(runs({ chat: [call(1, '[t1] look', 'old'), call(2, '[t1] look', 'new')], running: ['[t1] look'] }))
    expect(got.old!.running).toBe(false)
    expect(got.new).toMatchObject({ running: true, noLog: NO_LINE_YET })
  })

  test('a call line that was cut finds its running task and takes the whole description from the lines', () => {
    const full = `[t1] ${'long '.repeat(30)}end`
    const [cut] = runs({ chat: [call(1, `${full.slice(0, 40)}…`, 'a')], running: [full] })
    expect(cut).toMatchObject({ running: true, topic: { id: 't1' } })
    const [kept] = runs({ chat: [call(1, `${full.slice(0, 40)}…`, 'a')], records: [line(2, 'a', full, 'tool', 'Bash ls')] })
    expect(kept!.description).toBe(full)
  })

  test('a run with no line says why: older than the logs, or lost', () => {
    const got = byId(runs({ chat: [call(1, 'early', 'a'), call(5, 'late', 'b')], recordsSince: at(3) }))
    expect(got.a!.noLog).toBe(NO_LOG_OLD)
    expect(got.b!.noLog).toBe(NO_LOG_LOST)
    expect(runs({ chat: [call(1, 'any', 'a')], recordsSince: null })[0]!.noLog).toBe(NO_LOG_OLD)
  })

  test('an older call with no call id is named by its line', () => {
    expect(runs({ chat: [call(1, 'x', undefined, { id: 'm:x1' })] })[0]!.id).toBe('m:x1')
    expect(runs({ chat: [call(1, 'x')] })[0]!.id).toBe(at(1))
  })
})

describe('a subagent that a subagent starts', () => {
  const parent = [line(2, 'p', '[t3] rewrite', 'tool', 'Agent check area A'), line(2, 'p', '[t3] rewrite', 'tool', 'Agent write area B')]

  test('with kept lines it is linked to its parent and takes its topic', () => {
    const got = byId(
      runs({
        chat: [call(1, '[t3] rewrite', 'p', { topic: { id: 't3' } })],
        records: [...parent, line(3, 'c', 'check area A', 'tool', 'Bash ls')],
        running: ['[t3] rewrite'],
      }),
    )
    expect(got.c).toMatchObject({ parent: 'p', topic: { id: 't3' }, running: true })
    // The other call sent nothing, so its row comes from the parent's line.
    expect(got['p.2']).toMatchObject({ parent: 'p', description: 'write area B', running: true, noLog: NO_LOG_NESTED })
  })

  test('it is done once its parent writes again, or is done itself', () => {
    const records = [...parent, line(3, 'c', 'check area A', 'tool', 'Bash ls'), line(4, 'p', '[t3] rewrite', 'result', 'report')]
    const chat = [call(1, '[t3] rewrite', 'p')]
    expect(byId(runs({ chat, records, running: ['[t3] rewrite'] })).c!.running).toBe(false)
    expect(byId(runs({ chat, records })).c!.running).toBe(false)
    expect(byId(runs({ chat, records }))['p.2']!.running).toBe(false)
  })

  test('kept lines with no call anywhere are still a run', () => {
    const [run] = runs({ records: [line(1, 'z', '[t4] stray', 'tool', 'Bash ls'), { at: at(2), parent: 'y', from: 'agent', text: 'hi' }] })
    expect(run!).toMatchObject({ id: 'z', topic: { id: 't4' }, running: false })
    expect(runs({ records: [{ at: at(2), parent: 'y', from: 'agent', text: 'hi' }] })[0]!.description).toBe('a subagent')
  })
})
