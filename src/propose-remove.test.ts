// #map-manager: a removal can be staged with the propose verb, which the project's settings do
// not ask about, and the map manager runs none of the person's verbs. Through the real command
// line.
import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { fold } from './fold.ts'
import { readEvents } from './log.ts'
import { cli, scratchDir } from './test/harness.ts'

function store() {
  const dir = scratchDir('werk-propose-remove-')
  const log = join(dir, 'log.jsonl')
  const run = (args: string[], role = '') => cli(args, { cwd: dir, log, env: { WERK_CONVO: '', WERK_ROLE: role } })
  const card = (id: string, parent?: string) => {
    run([
      'add',
      id,
      '--title',
      `The ${id} rule holds`,
      '--why',
      'It is needed.',
      ...(parent ? ['--parent', parent] : []),
      '--status',
      'open',
    ])
    run(['accept', id, '--actor', 'you'])
  }
  card('what')
  card('a', 'what')
  card('b', 'a')
  const node = (id: string) => fold(readEvents(log)).nodes.get(id)
  return { run, node }
}

describe('werk propose --remove', () => {
  test('stages the removal and removes nothing, also with --actor you', () => {
    const s = store()
    const out = s.run(['propose', 'a', '--remove', '--reparent', '--actor', 'you'])
    expect(out.code).toBe(0)
    expect(out.stdout).toContain('a: removal proposed')
    expect(s.node('a')?.pending).toMatchObject({ remove: true, reparent: true })
  })

  test('refuses other changes in the same call, and --reparent alone', () => {
    const s = store()
    expect(s.run(['propose', 'a', '--remove', '--title', 'x']).code).not.toBe(0)
    expect(s.run(['propose', 'a', '--reparent']).code).not.toBe(0)
    expect(s.node('a')?.pending).toBeUndefined()
  })

  test('refuses the top card', () => {
    const s = store()
    expect(s.run(['propose', 'what', '--remove']).code).not.toBe(0)
  })

  test('the map manager can propose a removal', () => {
    const s = store()
    expect(s.run(['propose', 'b', '--remove'], 'map-manager').code).toBe(0)
    expect(s.node('b')?.pending).toMatchObject({ remove: true })
  })

  test('the map manager runs no accept, remove or restore, and nothing changes', () => {
    const s = store()
    s.run(['propose', 'b', '--remove'], 'map-manager')
    for (const args of [
      ['accept', 'b', '--actor', 'you'],
      ['remove', 'a'],
      ['remove', 'a', '--actor', 'you'],
      ['restore', 'a'],
    ]) {
      const out = s.run(args, 'map-manager')
      expect(out.code).not.toBe(0)
      expect(out.stderr).toContain('does not run')
    }
    expect(s.node('a')?.pending).toBeUndefined()
    expect(s.node('b')?.pending).toMatchObject({ remove: true })
  })
})
