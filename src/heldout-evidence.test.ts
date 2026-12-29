import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { evidenceDir, evidenceFile, latestEvidence, startEvidence } from './heldout-evidence.ts'
import type { Step } from './heldout-text.ts'

const STEPS: Step[] = [
  { id: '13.4', ticket: 'v0/13', text: 'Scenario: Send is disabled while the server is down\nGiven a page' },
  { id: '05.1', ticket: 'v0/05', text: 'Scenario: Show prints a card\nGiven a card' },
]

const project = () => mkdtempSync(join(tmpdir(), 'werk-evidence-'))

describe('the held-out evidence (#val-heldout-evidence)', () => {
  test('a run is on record from its start, with every step waiting, and the board sees each step as it ends', () => {
    const cwd = project()
    const ev = startEvidence(cwd, 'v0', 'final-1', STEPS)
    const read = () => latestEvidence(cwd, 'v0', 'final-')!
    expect(read().steps.map((s) => [s.id, s.title, s.state])).toEqual([
      ['13.4', 'Send is disabled while the server is down', 'waiting'],
      ['05.1', 'Show prints a card', 'waiting'],
    ])
    ev.running('13.4')
    expect(read().steps[0].state).toBe('running')
    ev.ended('13.4', { id: '13.4', result: 'fail', detail: 'tail' }, 41_000, 'the whole output')
    expect(read().steps[0]).toMatchObject({ state: 'fail', ms: 41_000, files: ['output.txt'] })
    expect(read().endedAt).toBeUndefined()
  })

  test('the end gives each step its last verdict, and a step no test ran keeps the verdict as its output', () => {
    const cwd = project()
    const ev = startEvidence(cwd, 'v0', 'final-1', STEPS)
    ev.finish([
      { id: '13.4', result: 'fail', detail: 'red' },
      { id: '05.1', result: 'binder-error', detail: 'the binder did not answer' },
    ])
    const index = latestEvidence(cwd, 'v0', 'final-')!
    expect(index.endedAt).toBeDefined()
    expect(index.steps.map((s) => s.state)).toEqual(['fail', 'not-run'])
    expect(readFileSync(join(evidenceDir(cwd, 'v0'), 'final-1', '05.1', 'output.txt'), 'utf8')).toBe('the binder did not answer')
  })

  test('a step that a writer session works on waits, and has its result when that session ends', () => {
    const cwd = project()
    const ev = startEvidence(cwd, 'v0', 'final-1', STEPS)
    const read = () => latestEvidence(cwd, 'v0', 'final-')!
    ev.ended('13.4', { id: '13.4', result: 'fail', detail: 'red' }, 1, 'the whole output')
    ev.waits('13.4')
    expect(read().steps.map((s) => s.state)).toEqual(['waiting', 'waiting'])
    ev.answered({ id: '13.4', result: 'pass', detail: 'bound again' })
    ev.answered({ id: '05.1', result: 'fail', detail: 'no card shows' })
    expect(read().steps.map((s) => [s.state, s.files])).toEqual([
      ['pass', ['output.txt']],
      ['fail', ['output.txt']],
    ])
    // A step with a test's output keeps it; a step with none keeps the verdict's detail.
    const output = (id: string) => readFileSync(join(evidenceDir(cwd, 'v0'), 'final-1', id, 'output.txt'), 'utf8')
    expect([output('13.4'), output('05.1')]).toEqual(['the whole output', 'no card shows'])
    expect(read().endedAt).toBeUndefined()
  })

  test('the newest run with the prefix is the one read, and a run of another kind is not', () => {
    const cwd = project()
    let t = 0
    const clock = () => new Date(Date.UTC(2026, 11, 18, 0, 0, t++))
    startEvidence(cwd, 'v0', 'final-1', STEPS, clock)
    startEvidence(cwd, 'v0', 'final-2', STEPS, clock)
    startEvidence(cwd, 'v0', 'own-13-1', STEPS, clock)
    expect(latestEvidence(cwd, 'v0', 'final-')?.label).toBe('final-2')
    expect(latestEvidence(cwd, 'v1', 'final-')).toBeUndefined()
  })

  test('a file request never reaches outside the run evidence', () => {
    const cwd = project()
    startEvidence(cwd, 'v0', 'final-1', STEPS).ended('13.4', { id: '13.4', result: 'fail', detail: '' }, 1, 'out')
    writeFileSync(join(cwd, 'secret.txt'), 'no')
    mkdirSync(join(cwd, '.werk'), { recursive: true })
    expect(evidenceFile(cwd, 'v0', 'final-1', '13.4', 'output.txt')).toBeDefined()
    expect(evidenceFile(cwd, 'v0', 'final-1', '13.4', '../../../../../secret.txt')).toBeUndefined()
    expect(evidenceFile(cwd, 'v0', '..', '..', 'secret.txt')).toBeUndefined()
    expect(evidenceFile(cwd, 'v0', 'final-1', '13.4', 'missing.png')).toBeUndefined()
  })
})
