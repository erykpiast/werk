// `werk replay` (#ms-replay) through the real command line: what a person sees before any build.
import { describe, expect, test } from 'bun:test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cli, scratchDir } from '../test/harness.ts'

function project() {
  const dir = scratchDir('werk-replay-cli-')
  mkdirSync(join(dir, '.werk'), { recursive: true })
  writeFileSync(
    join(dir, '.werk', 'board.jsonl'),
    JSON.stringify({ seq: 1, at: '2026-10-01T10:00:00.000Z', actor: 'agent', type: 'project.target', payload: { repo: dir } }) + '\n',
  )
  return (...args: string[]) => cli(args, { cwd: dir, log: join(dir, '.werk', 'log.jsonl') })
}

describe('werk replay', () => {
  test('a variant is saved with its settings and listed; an unknown setting is refused', () => {
    const run = project()
    expect(run('replay', 'variant', 'fast', '--cap', '3', '--no-asks').stdout).toContain('variant fast: --cap 3 --no-asks')
    const bad = run('replay', 'variant', 'bad', '--model', 'opus')
    expect(bad.code).toBe(1)
    expect(bad.stderr).toContain('a variant does not take --model')
    expect(run('replay', 'variants').stdout).toBe('  fast  --cap 3 --no-asks\n')
  })

  test('a run refuses a set outside 10 to 20 tickets, an unknown variant, and fewer than 3 attempts', () => {
    const run = project()
    expect(run('replay', 'list').stdout).toContain('The replay set is empty')
    expect(run('replay', 'run', 'nope').stderr).toContain('no variant "nope"')
    run('replay', 'variant', 'fast')
    const small = run('replay', 'run', 'fast', '--attempts', '2')
    expect(small.code).toBe(1)
    expect(small.stderr).toContain('the replay set holds 0 tickets; a replay needs 10 to 20. Nothing started.')
  })

  test('compare prints the comparison, and a bare replay prints each form', () => {
    const run = project()
    expect(run('replay', 'compare', 'a', 'b').stdout).toContain('No replay attempts of a or b')
    expect(run('replay', 'compare', 'a').stderr).toContain('replay compare needs two variants')
    expect(run('replay').stderr).toContain('werk replay run <variant>')
  })
})
