import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sortFinal } from './final-sort.ts'
import type { SortStep } from './final-sort.ts'
import { fakeClaude, git, makeRepo } from './testing/fixture.ts'
import type { FakeRule } from './testing/fake-claude.ts'

const PATH = process.env.PATH
let sessionDir: string
let pipelinePath: string

function use(rules: FakeRule[]) {
  const fake = fakeClaude(rules)
  process.env.PATH = `${fake.bin}:${PATH}`
  process.env.FAKE_CLAUDE_SCRIPT = fake.script
  return fake
}

afterAll(() => {
  process.env.PATH = PATH
  delete process.env.FAKE_CLAUDE_SCRIPT
})

beforeEach(() => {
  sessionDir = mkdtempSync(join(tmpdir(), 'werk-sort-sessions-'))
  pipelinePath = join(mkdtempSync(join(tmpdir(), 'werk-sort-pipe-')), 'pipeline.jsonl')
})

const red = (id: string, error: string): SortStep => ({
  id,
  ticket: 'r/01',
  name: `${id} a step`,
  text: `Given ${id}`,
  output: `running\n${error}\n(fail) ${id} [2.00ms]\n 0 pass\n 1 fail\n`,
})

const sort = (repo: string, steps: SortStep[]) =>
  sortFinal(repo, {
    run: 'r',
    label: 'final-1',
    red: steps,
    cardsOf: () => [],
    timeoutMs: 20_000,
    silenceMs: 20_000,
    sessionDir,
    after: 'r/01',
    pipelinePath,
  })

describe('the sort of the final run', () => {
  test('starts one read-only session per group, on a tree of the main line, and gives each group its cause', async () => {
    const repo = makeRepo({ 'src/client.ts': 'export const client = {}\n' })
    const fake = use([
      { role: 'red-sorter', match: 'request is not a function', result: '{"cause": "test", "why": "the test calls the client wrongly"}' },
      { role: 'red-sorter', match: 'unknown card', result: '{"cause": "product", "why": "the command rejects a removed card"}' },
    ])
    const r = await sort(repo, [
      red('01.1', 'TypeError: request is not a function'),
      red('03.1', 'error: unknown card'),
      red('02.1', 'TypeError: request is not a function'),
    ])
    expect(r.groups).toEqual([
      {
        error: 'TypeError: request is not a function',
        steps: ['01.1 a step', '02.1 a step'],
        cause: 'test',
        why: 'the test calls the client wrongly',
      },
      { error: 'error: unknown card', steps: ['03.1 a step'], cause: 'product', why: 'the command rejects a removed card' },
    ])
    const calls = fake.calls()
    expect(calls).toHaveLength(2)
    // The session works in a tree that holds the main line's files, not in the project folder.
    for (const c of calls) {
      expect(c.cwd).not.toBe(repo)
      expect(c.argv.join(' ')).toContain('Read,Grep,Glob')
    }
    expect(calls.find((c) => c.prompt.includes('request is not a function'))!.prompt).toContain('01.1 a step')
  })

  test('removes its tree and changes nothing in the project', async () => {
    const repo = makeRepo()
    use([{ role: 'red-sorter', result: '{"cause": "environment", "why": "w"}', files: { 'stray.txt': 'x' } }])
    await sort(repo, [red('01.1', 'error: port in use')])
    expect(git(repo, 'worktree', 'list').split('\n')).toHaveLength(1)
    expect(git(repo, 'status', '--porcelain')).toBe('')
  })

  test('records each session as a step of the pipeline log, under the merged ticket it follows', async () => {
    const repo = makeRepo()
    use([{ role: 'red-sorter', result: '{"cause": "product", "why": "w"}' }])
    await sort(repo, [red('01.1', 'error: a'), red('02.1', 'error: b')])
    const ended = readFileSync(pipelinePath, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((e) => e.type === 'step.ended')
    expect(ended.map((e) => e.payload.name).sort()).toEqual(['heldout-sort-final-1-1', 'heldout-sort-final-1-2'])
    expect(ended.every((e) => e.payload.ticket === 'r/01')).toBe(true)
    for (const e of ended) expect(existsSync(join(repo, e.payload.file))).toBe(true)
  })

  test('keeps a group with no cause when its session fails or its answer cannot be read', async () => {
    const repo = makeRepo()
    use([
      { role: 'red-sorter', match: 'error: a', exitCode: 1, stderr: 'boom' },
      { role: 'red-sorter', match: 'error: b', result: 'I could not tell.' },
    ])
    const r = await sort(repo, [red('01.1', 'error: a'), red('02.1', 'error: b')])
    expect(r.groups[0]).toMatchObject({ error: 'error: a', steps: ['01.1 a step'] })
    expect(r.groups[0].cause).toBeUndefined()
    expect(r.groups[0].why).toStartWith('the sort session failed')
    expect(r.groups[1]).toEqual({ error: 'error: b', steps: ['02.1 a step'], why: 'the sort session gave no cause that could be read' })
  })

  test('starts no session with no red step', async () => {
    const fake = use([{ role: 'red-sorter', result: '{}' }])
    expect(await sort(makeRepo(), [])).toEqual({ groups: [], costUsd: 0 })
    expect(fake.calls()).toHaveLength(0)
  })

  test('with no main line to read, keeps every group with no cause and starts no session', async () => {
    const fake = use([{ role: 'red-sorter', result: '{}' }])
    const r = await sortFinal(makeRepo(), {
      run: 'r',
      label: 'final-1',
      red: [red('01.1', 'error: a')],
      cardsOf: () => [],
      timeoutMs: 20_000,
      silenceMs: 20_000,
      sessionDir,
      mainLine: 'no-such-branch',
      pipelinePath,
    })
    expect(r.groups).toHaveLength(1)
    expect(r.groups[0].cause).toBeUndefined()
    expect(r.groups[0].why).toStartWith('no tree of the main line to read')
    expect(fake.calls()).toHaveLength(0)
  })
})
