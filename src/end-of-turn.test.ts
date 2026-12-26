import { describe, expect, test } from 'bun:test'
import { decide, editedFilesInTurn, isSourceFile, type StepResult, stepsFromMakefile } from './end-of-turn.ts'

const root = '/repo'
const line = (o: object) => JSON.stringify(o)
const prompt = (text: string) => line({ type: 'user', message: { content: text } })
const result = (id: string) => line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } })
const tool = (name: string, file_path: unknown) =>
  line({
    type: 'assistant',
    message: {
      content: [
        { type: 'text', text: 'x' },
        { type: 'tool_use', name, input: { file_path } },
      ],
    },
  })
const transcript = (...lines: string[]) => lines.join('\n')

describe('isSourceFile', () => {
  test('counts the code, the tests and the check configuration', () => {
    for (const p of [
      'src/a.ts',
      'src/a.test.ts',
      'web/app.js',
      'web/app.css',
      'e2e/map.spec.ts',
      'lint-rules/x.grit',
      '.claude/hooks/h.ts',
    ]) {
      expect(isSourceFile(p)).toBe(true)
    }
    for (const p of ['package.json', 'biome.jsonc', 'tsconfig.json', 'playwright.config.ts']) expect(isSourceFile(p)).toBe(true)
  })
  test('skips data, notes, fixtures and paths a shell would split', () => {
    for (const p of [
      '.werk/log.jsonl',
      'README.md',
      'src/notes.md',
      'e2e/fixtures/a.ts',
      'decision-map-data.json',
      'src/a b.ts',
      'src/(x)/a.ts',
    ]) {
      expect(isSourceFile(p)).toBe(false)
    }
  })
})

describe('editedFilesInTurn', () => {
  test('lists the files written or edited since the last prompt, once each, sorted', () => {
    const t = transcript(
      prompt('first'),
      tool('Edit', '/repo/src/old.ts'),
      prompt('second'),
      tool('Write', '/repo/src/b.ts'),
      result('1'),
      tool('Edit', '/repo/src/a.ts'),
      tool('MultiEdit', 'src/a.ts'),
    )
    expect(editedFilesInTurn(t, root)).toEqual(['src/a.ts', 'src/b.ts'])
  })
  test('a turn with no source edit gives no file', () => {
    const t = transcript(
      prompt('hi'),
      tool('Edit', '/repo/README.md'),
      tool('Read', '/repo/src/a.ts'),
      tool('Write', '/elsewhere/src/a.ts'),
      tool('Edit', 42),
    )
    expect(editedFilesInTurn(t, root)).toEqual([])
  })
  test('the hook feedback and tool results do not start a turn, so a second pass keeps the first pass files', () => {
    const feedback = line({ type: 'user', isMeta: true, message: { content: 'Stop hook feedback:\nerrors' } })
    const t = transcript(prompt('go'), tool('Edit', '/repo/src/a.ts'), feedback, tool('Edit', '/repo/src/b.ts'))
    expect(editedFilesInTurn(t, root)).toEqual(['src/a.ts', 'src/b.ts'])
  })
  test('a prompt that is an array of text blocks starts a turn, and a subagent edit does not count', () => {
    const blocks = line({ type: 'user', message: { content: [{ type: 'text', text: 'again' }] } })
    const side = line({
      type: 'assistant',
      isSidechain: true,
      message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: '/repo/src/s.ts' } }] },
    })
    expect(editedFilesInTurn(transcript(tool('Edit', '/repo/src/a.ts'), blocks, side), root)).toEqual([])
  })
  test('skips a line that is not JSON', () => {
    expect(editedFilesInTurn(transcript('not json', '', tool('Edit', '/repo/src/a.ts')), root)).toEqual(['src/a.ts'])
  })
})

describe('stepsFromMakefile', () => {
  const makefile = [
    'BUN_WANT := $(shell cat .bun-version)',
    '.PHONY: help fix check',
    'FILES ?=',
    'fix: bun-version ## Apply fixes',
    '\tbun run lint:fix $(FILES)',
    'check: lint typecheck test-coverage e2e ## Run every check',
    'lint: bun-version ## Lint',
    'typecheck: bun-version ## Type check',
    'test-coverage: bun-version',
    'e2e: bun-version',
    'spell-fix: bun-version',
  ].join('\n')
  test('runs every fix task, then the fast checks that only report', () => {
    expect(stepsFromMakefile(makefile)).toEqual({ fix: ['fix', 'spell-fix'], report: ['lint', 'typecheck'] })
  })
  test('a new check in check joins with no other change, and a slow one stays out', () => {
    const more = makefile.replace('typecheck test-coverage', 'typecheck deps test-coverage test-unit')
    expect(stepsFromMakefile(more).report).toEqual(['lint', 'typecheck', 'deps'])
  })
  test('a Makefile with no check task has no report step', () => {
    expect(stepsFromMakefile('fix:\n\ttrue\n')).toEqual({ fix: ['fix'], report: [] })
  })
})

describe('decide', () => {
  const r = (task: string, kind: StepResult['kind'], code: number, output = ''): StepResult => ({ task, kind, code, output })
  test('all steps green: exit 0, no message', () => {
    expect(decide([r('fix', 'fix', 0), r('lint', 'report', 0)], false)).toEqual({ code: 0, message: '' })
  })
  test('a failed report step exits 2 with its output, and names no passing step', () => {
    const d = decide([r('fix', 'fix', 1, 'same error'), r('lint', 'report', 1, 'bad import'), r('typecheck', 'report', 0, 'fine')], false)
    expect(d.code).toBe(2)
    expect(d.message).toContain('$ make lint (exit 1)\nbad import')
    expect(d.message).not.toContain('typecheck')
    expect(d.message).not.toContain('same error')
  })
  test('a failed fix step with no failed report step still exits 2', () => {
    const d = decide([r('fix', 'fix', 2, 'biome crashed'), r('lint', 'report', 0)], false)
    expect(d.code).toBe(2)
    expect(d.message).toContain('biome crashed')
  })
  test('on the second pass the hook exits 0 and says the merge checks report the rest', () => {
    const d = decide([r('lint', 'report', 1, 'bad'), r('typecheck', 'report', 2, 'worse')], true)
    expect(d.code).toBe(0)
    expect(d.message).toContain('lint, typecheck')
    expect(d.message).toContain('merge checks')
  })
  test('a long output is cut', () => {
    const d = decide([r('lint', 'report', 1, 'x'.repeat(9000))], false)
    expect(d.message.length).toBeLessThan(5000)
    expect(d.message).toContain('output cut')
  })
})
