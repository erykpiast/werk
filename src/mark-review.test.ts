import { afterEach, describe, expect, test } from 'bun:test'
import type { SpawnOptions } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  markedByAmend,
  readReviewRecord,
  REVIEW_LOG,
  REVIEW_RECORD,
  reviewBrief,
  reviewingCards,
  startReviewAfterAccept,
} from './mark-review.ts'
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

describe('startReviewAfterAccept', () => {
  const dirs: string[] = []
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
  })

  const write = (path: string, events: Event[]) => writeFileSync(path, events.map((e) => JSON.stringify(e)).join('\n') + '\n')
  const setup = (events: Event[]) => {
    const dir = mkdtempSync(join(tmpdir(), 'mark-review-'))
    dirs.push(dir)
    const logPath = join(dir, 'log.jsonl')
    write(logPath, events)
    return { dir, logPath }
  }
  const fakeSpawn = () => {
    const calls: { args: string[]; opts: SpawnOptions; unrefed: boolean }[] = []
    const spawnFn = (_cmd: string, args: string[], opts: SpawnOptions) => {
      const call = { args, opts, unrefed: false }
      calls.push(call)
      return {
        on: () => undefined,
        unref: () => {
          call.unrefed = true
        },
      }
    }
    return { calls, spawnFn }
  }

  test('the accept of an amend starts one detached reviewer for the cards it marked', () => {
    const { dir, logPath } = setup(log(...base, amend('a'), accept('a')))
    const { calls, spawnFn } = fakeSpawn()
    const cards = startReviewAfterAccept({ logPath, werkDir: dir, cwd: dir, fromSeq: 3, spawnFn })
    expect(cards).toEqual(['b'])
    expect(calls.length).toBe(1)
    expect(calls[0]!.args).toContain('mark-reviewer')
    expect(calls[0]!.args.join(' ')).toContain('- b')
    expect(calls[0]!.opts.detached).toBe(true)
    expect(calls[0]!.unrefed).toBe(true)
  })

  test('the reviewer output goes to a file beside the log', () => {
    const { dir, logPath } = setup(log(...base, amend('a'), accept('a')))
    startReviewAfterAccept({ logPath, werkDir: dir, cwd: dir, fromSeq: 3, spawnFn: fakeSpawn().spawnFn })
    expect(existsSync(join(dir, REVIEW_LOG))).toBe(true)
  })

  test('an accept that marks nothing starts no reviewer', () => {
    const { dir, logPath } = setup(log(...base, amend('b'), accept('b')))
    const { calls, spawnFn } = fakeSpawn()
    expect(startReviewAfterAccept({ logPath, werkDir: dir, cwd: dir, fromSeq: 3, spawnFn })).toEqual([])
    expect(calls.length).toBe(0)
  })
})

describe('reviewingCards', () => {
  const record = { cards: ['b', 'c'], pid: 42, at: '2026-11-08T10:00:00.000Z' }

  test('lists the record cards that are still stale while the process is alive', () => {
    expect(
      reviewingCards(
        record,
        () => new Set(['b']),
        () => true,
      ),
    ).toEqual(['b'])
  })

  test('a dead process lists nothing', () => {
    expect(
      reviewingCards(
        record,
        () => new Set(['b', 'c']),
        () => false,
      ),
    ).toEqual([])
  })

  test('no record lists nothing', () => {
    expect(
      reviewingCards(
        null,
        () => new Set(['b']),
        () => true,
      ),
    ).toEqual([])
  })
})

describe('the review record', () => {
  const dirs: string[] = []
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
  })

  test('a start with a process id writes the cards and the process beside the log', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mark-review-'))
    dirs.push(dir)
    const logPath = join(dir, 'log.jsonl')
    writeFileSync(
      logPath,
      log(...base, amend('a'), accept('a'))
        .map((e) => JSON.stringify(e))
        .join('\n') + '\n',
    )
    const spawnFn = () => ({ pid: 1234, on: () => undefined, unref: () => undefined })
    startReviewAfterAccept({ logPath, werkDir: dir, cwd: dir, fromSeq: 3, spawnFn })
    expect(readReviewRecord(dir)).toMatchObject({ cards: ['b'], pid: 1234 })
  })

  test('a missing or broken record reads as none', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mark-review-'))
    dirs.push(dir)
    expect(readReviewRecord(dir)).toBeNull()
    writeFileSync(join(dir, REVIEW_RECORD), '{not json')
    expect(readReviewRecord(dir)).toBeNull()
  })
})
