import { describe, expect, test } from 'bun:test'
import { appendFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readBoard } from './board.ts'
import { agentEnv } from './instructions.ts'
import { sessionWerk } from './session-werk.ts'

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'werk-session-test-'))
  const board = join(dir, 'board.jsonl')
  writeFileSync(
    board,
    JSON.stringify({ seq: 1, at: '2026-12-17T10:00:00.000Z', actor: 'you', type: 'ticket.planned', payload: { id: 't1' } }) + '\n',
  )
  return { log: join(dir, 'log.jsonl'), board }
}

/** The staged board the session's command names. */
const stagedOf = (bin: string) => /WERK_BOARD='([^']+)'/.exec(readFileSync(join(bin, 'werk'), 'utf8'))![1]
const line = (seq: number, type: string, payload: object) =>
  JSON.stringify({ seq, at: '2026-12-17T10:01:00.000Z', actor: 'agent', type, payload }) + '\n'

describe('a session reaches the map and the board through its own werk command (#build-session-werk)', () => {
  test('the command names the map and a copy of the board, never the board itself', () => {
    const p = scratch()
    const s = sessionWerk({ ...p, ticket: 't1' })
    const script = readFileSync(join(s.bin, 'werk'), 'utf8')
    expect(script).toContain(`WERK_LOG='${p.log}'`)
    expect(stagedOf(s.bin)).not.toBe(p.board)
    expect(readFileSync(stagedOf(s.bin), 'utf8')).toBe(readFileSync(p.board, 'utf8'))
    s.dispose()
    expect(existsSync(s.bin)).toBe(false)
  })

  test('the session environment names no map and no board, and its command comes first on PATH', () => {
    const was = { log: process.env.WERK_LOG, board: process.env.WERK_BOARD }
    process.env.WERK_LOG = '/somewhere/log.jsonl'
    process.env.WERK_BOARD = '/somewhere/board.jsonl'
    try {
      const env = agentEnv('builder', {}, '/tmp/session-bin')
      expect(env.WERK_LOG).toBeUndefined()
      expect(env.WERK_BOARD).toBeUndefined()
      expect(env.PATH!.split(':')[0]).toBe('/tmp/session-bin')
    } finally {
      process.env.WERK_LOG = was.log
      process.env.WERK_BOARD = was.board
    }
  })

  test('the session environment holds no other werk setting of the run, only the role and what the caller passes', () => {
    const was = { dev: process.env.WERK_DEV, convo: process.env.WERK_CONVO }
    process.env.WERK_DEV = '1'
    process.env.WERK_CONVO = 'v0-6'
    try {
      const env = agentEnv('builder', { WERK_SESSION: 'build:t1' }, '/tmp/session-bin')
      expect(env.WERK_DEV).toBeUndefined()
      expect(env.WERK_CONVO).toBeUndefined()
      expect(env.WERK_SESSION).toBe('build:t1')
      expect(env.WERK_ROLE).toBe('builder')
    } finally {
      for (const [name, value] of [
        ['WERK_DEV', was.dev],
        ['WERK_CONVO', was.convo],
      ] as const)
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
    }
  })
})

describe("only the decisions and causes of the session's own ticket reach the board (#build-session-board)", () => {
  test('a decision and a cause move; another ticket, another kind and a line that is not JSON stay behind', () => {
    const p = scratch()
    const s = sessionWerk({ ...p, ticket: 't1' })
    const staged = stagedOf(s.bin)
    appendFileSync(staged, line(2, 'ticket.decision', { id: 't1', decision: 'd1', question: 'Where?' }))
    appendFileSync(staged, 'not json, a test wrote it\n')
    appendFileSync(staged, line(3, 'ticket.decision', { id: 't2', decision: 'd1' }))
    appendFileSync(staged, line(4, 'ticket.moved', { id: 't1', to: 'done' }))
    appendFileSync(staged, line(5, 'ticket.cause', { id: 't1', cause: 'builder-error', reason: 'r' }))
    expect(s.merge()).toBe(2)
    const board = readBoard(p.board)
    expect(board.map((e) => [e.seq, e.type])).toEqual([
      [1, 'ticket.planned'],
      [2, 'ticket.decision'],
      [3, 'ticket.cause'],
    ])
    // A second merge moves nothing twice.
    expect(s.merge()).toBe(0)
    s.dispose()
  })
})
