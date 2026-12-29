import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appendBoard, foldBoard, readBoard } from './board.ts'
import type { BoardEvent } from './board.ts'
import { judgeFinal } from './final-sort.ts'
import type { FinalRed } from './final-sort.ts'
import { readJudged, readSteps, recordJudged } from './heldout.ts'
import type { Step, StepVerdict } from './heldout-text.ts'
import type { Judge } from './step-judge.ts'
import type { FakeRule } from './testing/fake-claude.ts'
import { fakeClaude, git, makeRepo, readJsonl } from './testing/fixture.ts'
import type { Graph, GraphNode } from './types.ts'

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
  sessionDir = mkdtempSync(join(tmpdir(), 'werk-judge-sessions-'))
  pipelinePath = join(mkdtempSync(join(tmpdir(), 'werk-judge-pipe-')), 'pipeline.jsonl')
})

const card = {
  id: 'tabs',
  kind: 'card',
  status: 'decided',
  title: 'The Map tab opens the last card',
  why: 'A person goes back to where they were.',
  body: 'The Map tab opens the card that the person read last.',
} as GraphNode
const QUOTE = 'The Map tab opens the card that the person read last.'

const scenario = (name: string) => `Scenario: ${name}\nGiven a project\nWhen the person opens ${name}\nThen it shows`

/** A project with one ticket of the run and its two held-out steps. */
function project() {
  const repo = makeRepo({ 'src/client.ts': 'export const client = {}\n' })
  const boardPath = join(repo, '.werk', 'board.jsonl')
  mkdirSync(join(repo, '.werk', 'heldout', 'r'), { recursive: true })
  appendBoard('ticket.planned', { id: 'r/01', run: 'r', file: 'x', title: 'T', blockedBy: [] }, { path: boardPath })
  writeFileSync(join(repo, '.werk', 'heldout', 'r', '01.steps.md'), `${scenario('the list')}\n\n${scenario('the map')}\n`)
  const judge: Judge = {
    cwd: repo,
    run: 'r',
    boardPath,
    logPath: join(repo, '.werk', 'log.jsonl'),
    graph: () => ({ nodes: new Map([[card.id, card]]) }) as unknown as Graph,
    brief: () => ({
      ticket: {
        file: '01.md',
        num: 1,
        title: 'T',
        cites: ['tabs'],
        blockedBy: [],
        stories: [],
        touches: [],
        whatToBuild: 'w',
        acceptance: [],
        checks: [],
        namesFiles: false,
      },
      stories: [],
      cards: [card],
    }),
    timeoutMs: 20_000,
    silenceMs: 20_000,
    sessionDir,
    pipelinePath,
  }
  const steps = () => readSteps(repo, 'r')
  const red = (ids = ['01.1', '01.2']): FinalRed[] =>
    steps()
      .filter((s) => ids.includes(s.id))
      .map((s) => ({ ...s, detail: `${s.id} saw nothing` }))
  return { repo, boardPath, judge, steps, red, events: () => readJsonl<BoardEvent>(boardPath) }
}

const noRerun = async () => ({ verdicts: [] as StepVerdict[], costUsd: 0 })
const rerun = (result: StepVerdict['result']) => async (steps: Step[]) => ({
  verdicts: steps.map((s): StepVerdict => ({ id: s.id, result, detail: 'ran again' })),
  costUsd: 0,
})

/** A judge's rule for the step whose name holds `name`. */
const rules = (name: string, answer: object, times?: number): FakeRule => ({
  role: 'arbiter',
  match: `## The step: 01\\.\\d ${name}`,
  result: JSON.stringify(answer),
  ...(times ? { times } : {}),
})

const WRONG = { verdict: 'step', why: 'the step wants the map home', card: 'tabs', quote: QUOTE }

describe('the judge of the final run (#val-heldout-final-sort)', () => {
  test('reads every red step in a tree of the main line, then groups the steps by cause', async () => {
    const p = project()
    const fake = use([
      { role: 'arbiter', match: 'Group the steps by cause', result: '[{"cause": "nothing is saved", "steps": ["01.1", "01.2"]}]' },
      { role: 'arbiter', result: '{"verdict": "product", "why": "the list is not saved"}' },
    ])
    const r = await judgeFinal(p.repo, { judge: p.judge, label: 'final-1', red: p.red(), covered: new Set(), rerun: noRerun })
    expect(r.groups).toEqual([
      {
        summary: 'nothing is saved',
        steps: ['01.1 the list', '01.2 the map'],
        cause: 'product',
        why: 'the list is not saved',
      },
    ])
    expect(r.red.map((s) => s.id)).toEqual(['01.1', '01.2'])
    const calls = fake.calls()
    expect(calls).toHaveLength(3)
    for (const c of calls) {
      expect(c.cwd).not.toBe(p.repo)
      expect(c.argv.join(' ')).toContain('Read,Grep,Glob')
    }
    expect(git(p.repo, 'worktree', 'list').split('\n')).toHaveLength(1)
    const names = readJsonl<{ type: string; payload: { name: string; ticket: string } }>(pipelinePath)
      .filter((e) => e.type === 'step.ended')
      .map((e) => e.payload.name)
      .sort()
    expect(names).toEqual(['judge-final-1-01.1', 'judge-final-1-01.2', 'judge-final-1-causes'])
  })

  test('rewrites a step that a quoted card rules out, and a step green after that is not red', async () => {
    const p = project()
    use([
      { role: 'step-author', result: scenario('the last card') },
      rules('the map', WRONG),
      rules('the list', { verdict: 'test', why: 'an old text' }),
    ])
    const r = await judgeFinal(p.repo, { judge: p.judge, label: 'final-1', red: p.red(), covered: new Set(), rerun: rerun('pass') })
    expect(r.red.map((s) => s.id)).toEqual(['01.1'])
    expect(r.groups.map((g) => g.cause)).toEqual(['test'])
    // The other step keeps its id and its text.
    expect(p.steps().map((s) => [s.id, s.text.split('\n')[0]])).toEqual([
      ['01.1', 'Scenario: the list'],
      ['01.2', 'Scenario: the last card'],
    ])
    expect(
      p.events().find((e) => e.type === 'ticket.step-judged' && (e.payload as { action: string }).action === 'rewritten')?.payload,
    ).toMatchObject({ id: 'r/01', step: '01.2 the map', card: 'tabs', quote: QUOTE })
  })

  test('drops a rewritten step that its new test rules out too', async () => {
    const p = project()
    use([{ role: 'step-author', result: scenario('the last card') }, rules('the map', WRONG), rules('the last card', WRONG)])
    const r = await judgeFinal(p.repo, { judge: p.judge, label: 'final-1', red: p.red(['01.2']), covered: new Set(), rerun: rerun('fail') })
    expect(r.red).toEqual([])
    expect(r.groups).toEqual([])
    expect(p.steps().map((s) => s.id)).toEqual(['01.1'])
  })

  test('drops a step when the step author finds nothing left to check, and keeps the other ids', async () => {
    const p = project()
    use([{ role: 'step-author', result: 'NO STEPS' }, rules('the list', WRONG)])
    const r = await judgeFinal(p.repo, { judge: p.judge, label: 'final-1', red: p.red(['01.1']), covered: new Set(), rerun: noRerun })
    expect(r.red).toEqual([])
    expect(p.steps().map((s) => s.id)).toEqual(['01.2'])
  })

  test('changes no step on a quote that is not in the card: the step goes to the person', async () => {
    const p = project()
    const before = p.steps()
    const fake = use([rules('the map', { ...WRONG, quote: 'The Map tab always opens the home screen.' })])
    const r = await judgeFinal(p.repo, { judge: p.judge, label: 'final-1', red: p.red(['01.2']), covered: new Set(), rerun: noRerun })
    expect(fake.calls()).toHaveLength(2)
    expect(fake.calls()[1].prompt).toContain('Your earlier answer was refused: the quote is not in #tabs')
    expect(p.steps()).toEqual(before)
    expect(r.groups[0]!).toMatchObject({ cause: 'question' })
    expect(foldBoard(readBoard(p.boardPath)).tickets.get('r/01')!.decisions).toMatchObject([
      { source: 'heldout', blocking: true, chosen: '' },
    ])
  })

  test('asks a question once, and judges no step again that a follow-up carries', async () => {
    const p = project()
    const [list, map] = p.steps() as [Step, Step]
    recordJudged(p.repo, 'r', list, { id: list.id, action: 'question', verdict: 'question', why: 'two cards disagree' })
    recordJudged(p.repo, 'r', map, { id: map.id, action: 'product', verdict: 'product', why: 'not saved' })
    const fake = use([{ role: 'arbiter', match: 'Group the steps by cause', result: 'no' }])
    const r = await judgeFinal(p.repo, { judge: p.judge, label: 'final-2', red: p.red(), covered: new Set(['01.2']), rerun: noRerun })
    expect(fake.calls().every((c) => c.prompt.includes('Group the steps by cause'))).toBe(true)
    expect(r.groups.map((g) => g.cause)).toEqual(['question', 'product'])
    expect(foldBoard(readBoard(p.boardPath)).tickets.get('r/01')!.decisions).toEqual([])
  })

  test('keeps a step red with no cause when the judge gives no answer', async () => {
    const p = project()
    use([{ role: 'arbiter', exitCode: 1, stderr: 'boom' }])
    const r = await judgeFinal(p.repo, { judge: p.judge, label: 'final-1', red: p.red(['01.1']), covered: new Set(), rerun: noRerun })
    expect(r.red.map((s) => s.id)).toEqual(['01.1'])
    expect(r.groups[0]!.cause).toBeUndefined()
    expect(readJudged(p.repo, 'r')).not.toEqual({})
  })

  test('with no main line to read, names no cause and starts no session', async () => {
    const p = project()
    const fake = use([{ role: 'arbiter', result: '{}' }])
    const r = await judgeFinal(p.repo, {
      judge: p.judge,
      label: 'final-1',
      red: p.red(),
      covered: new Set(),
      rerun: noRerun,
      mainLine: 'no-such-branch',
    })
    expect(r.groups).toHaveLength(2)
    expect(r.groups[0]!.summary).toStartWith('no tree of the main line to read')
    expect(fake.calls()).toHaveLength(0)
    expect(existsSync(join(p.repo, '.werk', 'heldout', 'r', 'judged.json'))).toBe(false)
    expect(readFileSync(join(p.repo, '.werk', 'heldout', 'r', '01.steps.md'), 'utf8')).toContain('the map')
  })
})
