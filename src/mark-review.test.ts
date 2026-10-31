import { afterEach, describe, expect, test } from 'bun:test'
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { markedByAmend, reviewBrief, startMarkReview } from './mark-review.ts'
import type { RunAgent } from './sysdiag-sync.ts'
import type { Event, EventType } from './types.ts'

type Raw = [EventType, Record<string, unknown>]

function log(...events: Raw[]): Event[] {
  return events.map(([type, payload], i) => ({
    seq: i + 1,
    at: `2026-10-10T10:${String(i).padStart(2, '0')}:00.000Z`,
    actor: 'agent' as const,
    type,
    payload,
  }))
}

const card = (id: string): Raw => ['node.added', { id, kind: 'card', title: id, status: 'decided' }]
const dep = (from: string, to: string): Raw => ['edge.added', { from, to, type: 'depends_on', why: 'takes it' }]
const amend = (id: string): Raw => ['change.proposed', { id, ops: [{ tag: 'elaborated', old: 'x', new: 'y' }] }]
const accept = (id: string): Raw => ['change.accepted', { id }]

const base: Raw[] = [card('a'), card('b'), dep('b', 'a')]

describe('markedByAmend', () => {
  test('an accepted amend marks the card that depends on the amended card', () => {
    const events = log(...base, amend('a'), accept('a'))
    expect(markedByAmend(events, 3)).toEqual(['b'])
  })

  test('marks that exist before the position are not reviewed again', () => {
    const events = log(...base, amend('a'), accept('a'))
    expect(markedByAmend(events, events.length)).toEqual([])
  })

  test('a proposal that is not accepted marks nothing', () => {
    const events = log(...base, amend('a'))
    expect(markedByAmend(events, 3)).toEqual([])
  })

  test('a reopen marks cards, and is not an amend', () => {
    const events = log(...base, ['status.set', { id: 'a', status: 'open' }])
    expect(markedByAmend(events, 3)).toEqual([])
  })
})

describe('reviewBrief', () => {
  test('names every marked card', () => {
    const brief = reviewBrief(['b', 'c'])
    expect(brief).toContain('- b')
    expect(brief).toContain('- c')
  })
})

describe('startMarkReview', () => {
  const dirs: string[] = []
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
  })

  const write = (path: string, events: Event[]) => writeFileSync(path, events.map((e) => JSON.stringify(e)).join('\n') + '\n')

  test('a person-accepted amend starts one reviewer for the cards it marked', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mark-review-'))
    dirs.push(dir)
    const logPath = join(dir, 'log.jsonl')
    const before = log(...base)
    write(logPath, before)
    const calls: { agent: string; prompt: string }[] = []
    const runAgent: RunAgent = async (agent, prompt) => {
      calls.push({ agent, prompt })
      return { ok: true, out: '' }
    }
    const review = startMarkReview({ logPath, runAgent, debounceMs: 5 })

    const after = log(...base, amend('a'), accept('a'))
    appendFileSync(logPath, after.slice(before.length).map((e) => JSON.stringify(e) + '\n').join(''))
    review.poke()
    await Bun.sleep(80)
    review.stop()

    expect(calls.length).toBe(1)
    expect(calls[0]!.agent).toBe('mark-reviewer')
    expect(calls[0]!.prompt).toContain('- b')
  })

  test('a failed run is tried again on the next log change', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mark-review-'))
    dirs.push(dir)
    const logPath = join(dir, 'log.jsonl')
    const before = log(...base)
    write(logPath, before)
    let ok = false
    let n = 0
    const runAgent: RunAgent = async () => {
      n++
      return { ok, out: 'boom' }
    }
    const review = startMarkReview({ logPath, runAgent, debounceMs: 5 })
    write(logPath, log(...base, amend('a'), accept('a')))
    review.poke()
    await Bun.sleep(60)
    ok = true
    review.poke()
    await Bun.sleep(60)
    review.poke()
    await Bun.sleep(60)
    review.stop()
    expect(n).toBe(2)
  })
})
