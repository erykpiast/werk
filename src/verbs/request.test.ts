// The request verb, the queue order it writes, and the map write guard, through the real
// command line (#map-manager-request, #map-manager, #map-manager-only-writer).
import { describe, expect, test } from 'bun:test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cli, scratchDir } from '../test/harness.ts'

/** A scratch store with an assistant conversation whose chat log holds `lines`. */
function store(lines: object[] = []) {
  const dir = scratchDir('werk-request-')
  const log = join(dir, 'log.jsonl')
  const convo = join(dir, 'conversations', 'assistant')
  mkdirSync(convo, { recursive: true })
  writeFileSync(join(convo, 'chat.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + (lines.length ? '\n' : ''))
  const run = (args: string[], env: Record<string, string> = {}) =>
    cli(args, { cwd: dir, log, env: { WERK_CONVO: '', WERK_ROLE: '', ...env } })
  const queue = () =>
    readFileSync(join(dir, 'map-requests.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l))
  return { dir, log, run, queue }
}

const msg = (from: string, text: string) => ({ at: '2026-12-26T10:00:00.000Z', from, text })

describe('werk request', () => {
  test('queues a request with its brief, its conversation, its span and its topic', () => {
    const s = store([msg('you', 'a'), msg('agent', 'b')])
    const out = s.run(['request', 'Retries are three', '--convo', 'assistant', '--from', '0', '--to', '1', '--topic', 't2'])
    expect(out.code).toBe(0)
    expect(out.stdout).toContain('queued r1 for the map manager: "Retries are three"')
    expect(out.stdout).toContain('assistant, messages 0 to 1')
    expect(out.stdout).toContain('no request is ahead of it')
    expect(s.queue()).toEqual([
      { type: 'request', id: 'r1', at: expect.any(String), brief: 'Retries are three', convo: 'assistant', from: 0, to: 1, topic: 't2' },
    ])
  })

  test('requests keep their arrival order, and each says how many wait ahead of it', () => {
    const s = store([msg('you', 'a')])
    s.run(['request', 'first', '--convo', 'assistant'])
    const second = s.run(['request', 'second', '--convo', 'assistant'])
    const third = s.run(['request', 'third', '--convo', 'assistant'])
    expect(second.stdout).toContain('1 request is ahead of it')
    expect(third.stdout).toContain('2 requests are ahead of it')
    expect(s.queue().map((l) => [l.id, l.brief])).toEqual([
      ['r1', 'first'],
      ['r2', 'second'],
      ['r3', 'third'],
    ])
  })

  test('the conversation comes from the session when no --convo is given', () => {
    const s = store([msg('you', 'a')])
    expect(s.run(['request', 'x'], { WERK_CONVO: 'assistant' }).code).toBe(0)
    expect(s.queue()[0].convo).toBe('assistant')
  })

  test('with no span, the pointer runs from the third last message of the person to the end', () => {
    const s = store([
      msg('you', '1'),
      msg('agent', '2'),
      msg('you', '3'),
      msg('agent', '4'),
      msg('you', '5'),
      msg('you', '6'),
      msg('agent', '7'),
    ])
    s.run(['request', 'x', '--convo', 'assistant'])
    expect(s.queue()[0]).toMatchObject({ from: 2, to: 6 })
  })

  test('refuses a request with no brief, no conversation, an unknown one, a bad span or a bad topic', () => {
    const s = store([msg('you', 'a')])
    const refusals: Array<[string[], string]> = [
      [['request', '--convo', 'assistant'], 'request needs a brief'],
      [['request', 'x'], 'request needs --convo'],
      [['request', 'x', '--convo', 'nowhere'], 'no conversation named "nowhere"'],
      [['request', 'x', '--convo', 'assistant', '--from', '5', '--to', '2'], '--from must not be after --to'],
      [['request', 'x', '--convo', 'assistant', '--from', 'two'], '--from takes a line position'],
      [['request', 'x', '--convo', 'assistant', '--topic', 'retries'], '--topic takes a topic id'],
    ]
    for (const [args, says] of refusals) {
      const out = s.run(args)
      expect(out.code).toBe(1)
      expect(out.stderr).toContain(says)
    }
  })

  test('recall prints the span a request points at, each line with its position', () => {
    const s = store([msg('you', 'zero'), msg('agent', 'one'), msg('system', 'skip'), msg('you', 'three')])
    const out = s.run(['recall', 'assistant', '--from', '1', '--to', '3'])
    expect(out.code).toBe(0)
    expect(out.stdout).toContain('[1] [2026-12-26 10:00] agent')
    expect(out.stdout).toContain('[3] [2026-12-26 10:00] you')
    expect(out.stdout).not.toContain('zero')
    expect(out.stdout).not.toContain('skip')
  })
})

describe('the map write guard', () => {
  test('a write from the assistant role refuses, names the request verb and appends nothing', () => {
    const s = store()
    const out = s.run(['add', 'retries', '--title', 'Retries are three'], { WERK_ROLE: 'assistant' })
    expect(out.code).toBe(1)
    expect(out.stderr).toContain('werk request')
    expect(() => readFileSync(s.log, 'utf8')).toThrow()
  })

  test('a note on a card refuses too', () => {
    const s = store()
    s.run(['add', 'retries', '--title', 'Retries are three'])
    const out = s.run(['say', 'retries', 'a note'], { WERK_ROLE: 'assistant' })
    expect(out.code).toBe(1)
    expect(out.stderr).toContain('werk request')
  })

  test('reads and requests stay open to the assistant role', () => {
    const s = store([msg('you', 'a')])
    s.run(['add', 'retries', '--title', 'Retries are three'])
    expect(s.run(['show', 'retries'], { WERK_ROLE: 'assistant' }).stdout).toContain('Retries are three')
    expect(s.run(['request', 'x', '--convo', 'assistant'], { WERK_ROLE: 'assistant' }).code).toBe(0)
  })

  // #ui-diagram-sync-agents: the shared settings let an agent run any werk command, so the
  // role is what keeps the diagram agents off the map, directly or through the map manager.
  test('the diagram agents read the map, and no write or request of theirs gets through', () => {
    const s = store([msg('you', 'a')])
    s.run(['add', 'retries', '--title', 'Retries are three'])
    const before = readFileSync(s.log, 'utf8')
    for (const WERK_ROLE of ['sysdiag-scout', 'sysdiag-updater']) {
      for (const args of [
        ['add', 'x', '--title', 'X'],
        ['say', 'retries', 'a note'],
        ['discard', 'retries'],
        ['request', 'x', '--convo', 'assistant'],
      ]) {
        const out = s.run(args, { WERK_ROLE })
        expect(out.code).toBe(1)
        expect(out.stderr).toContain(`${WERK_ROLE} agent reads the map and never changes it`)
      }
      expect(s.run(['show', 'retries'], { WERK_ROLE }).stdout).toContain('Retries are three')
    }
    expect(readFileSync(s.log, 'utf8')).toBe(before)
    expect(() => s.queue()).toThrow()
  })

  test('the map manager, a normal tab and the person write as before', () => {
    const s = store()
    expect(s.run(['add', 'a', '--title', 'A'], { WERK_ROLE: 'map-manager' }).code).toBe(0)
    expect(s.run(['add', 'b', '--title', 'B'], { WERK_ROLE: 'chat' }).code).toBe(0)
    expect(s.run(['add', 'c', '--title', 'C']).code).toBe(0)
  })
})
