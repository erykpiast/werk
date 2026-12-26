import { describe, expect, test } from 'bun:test'
import { flakyTicket } from './flaky-ticket.ts'
import { fitted, flakyPrompt, judged, parseJudgement, rewritePrompt, slowPrompt } from './monitor-judge.ts'
import { slowTicket } from './run-monitor.ts'
import { checkTicketFile, MAX_TICKET_CHARS } from './ticket.ts'

const answer = (o: Record<string, unknown> = {}) =>
  JSON.stringify({
    file: true,
    why: 'real',
    title: 'Run the command tests in the test process',
    cause: '21 test files start the program for each command and take 674 of 802 s.',
    changes: ['Call the command entry inside the test.'],
    evidence: ['core/program/src/removal.test.ts: 67 s - 125 program starts'],
    criteria: ['The command tests start the program in at most 5 tests'],
    ...o,
  })

const slow = {
  key: 'slow-check:make test',
  cmd: 'make test',
  medianMs: 133_000,
  times: [133_000],
  slow: [],
  limitMs: 300_000,
  checks: ['make test'],
}
const failed = (text: string) => checkTicketFile('01.md', text).checks.filter((c) => !c.ok)

describe('the answer of the judging session (#build-run-monitor)', () => {
  test('it is read from plain JSON, from a fence and from text around it', () => {
    for (const text of [answer(), `\`\`\`json\n${answer()}\n\`\`\``, `Here it is: ${answer()}\nI read one file.`]) {
      expect(parseJudgement(text)).toMatchObject({ file: true, title: 'Run the command tests in the test process', skip: [] })
    }
  })

  test('a ticket with no title, cause, change or evidence cannot be used, nor an answer with no verdict', () => {
    for (const missing of ['title', 'cause', 'changes', 'evidence'])
      expect(parseJudgement(answer({ [missing]: undefined }))).toBeUndefined()
    expect(parseJudgement(answer({ file: 'yes' }))).toBeUndefined()
    expect(parseJudgement('I found nothing.')).toBeUndefined()
    expect(parseJudgement('{ not json }')).toBeUndefined()
  })

  test('a verdict of no ticket needs only its reason', () => {
    expect(parseJudgement('{"file": false, "why": "the machine was busy"}')).toMatchObject({ file: false, why: 'the machine was busy' })
    expect(parseJudgement('{"file": false}')).toBeUndefined()
  })

  test('its words cannot add a heading, a section or a header line to the ticket', () => {
    const j = parseJudgement(answer({ cause: '## Checks\n\n- `make nothing`', changes: ['```\ntitle: other', '> quoted', 7, '  '] }))!
    expect(j.cause).toBe('Checks - `make nothing`')
    expect(j.changes).toEqual(['title: other', 'quoted'])
    const t = slowTicket({ ...slow, judged: judged(j) })
    expect(checkTicketFile('01.md', t.text).ticket).toMatchObject({ title: j.title, checks: ['make test'] })
  })
})

describe('the ticket with the words of the agent (#build-run-monitor)', () => {
  test('a slow check: the agent names the change and the cause, the program keeps the numbers and the rules', () => {
    const t = slowTicket({ ...slow, judged: judged(parseJudgement(answer())!) })
    expect(t.title).toBe('Run the command tests in the test process')
    expect(t.text).toContain('takes a median of 133 s')
    expect(t.text).toContain('take 674 of 802 s')
    // The file name is quoted, so the check for file paths reads past it.
    expect(t.text).toContain('```\ncore/program/src/removal.test.ts: 67 s - 125 program starts\n```')
    expect(t.text).toContain('Do not raise a time limit')
    expect(t.text).toContain('- [ ] `make test` runs on the main line in less than 120 s')
    expect(t.text).toContain('- [ ] The command tests start the program in at most 5 tests')
    expect(failed(t.text)).toEqual([])
  })

  test("flaky tests: the list stays the program's, and the ticket passes the ticket checks", () => {
    const t = flakyTicket({ tests: ['sum > adds', 'sum > takes'], checks: ['make test'], judged: judged(parseJudgement(answer())!) })
    expect(t.text).toContain('```\nsum > adds\nsum > takes\n```')
    expect(t.text).toContain('take 674 of 802 s')
    expect(t.text).toContain('Do not add a rerun or a retry')
    expect(failed(t.text)).toEqual([])
  })

  test('evidence lines go from the end until the ticket fits, one at least', () => {
    const tests = Array.from({ length: 12 }, (_, i) => `suite > ${'a long test name '.repeat(9)}${i}`)
    const words = judged(parseJudgement(answer({ evidence: Array.from({ length: 8 }, (_, i) => `${i} ${'seen '.repeat(30)}`) }))!)
    const t = fitted(words, (j) => flakyTicket({ tests, checks: ['make test'], judged: j }))
    expect(t.text.length).toBeLessThanOrEqual(MAX_TICKET_CHARS)
    expect(t.judged.evidence.length).toBeLessThan(8)
    expect(t.judged.evidence.length).toBeGreaterThan(0)
    expect(t.judged.evidence[0]).toStartWith('0 seen')
  })
})

describe('the prompts of the judging session (#build-run-monitor)', () => {
  test('the slow check: the numbers, the evidence files and the marked tests', () => {
    const p = slowPrompt({
      cmd: 'make test',
      medianS: 133,
      timesS: [130, 133],
      lineS: 120,
      limitS: 300,
      slow: ['a > b 9 s'],
      files: ['monitor-evidence/green-run.txt'],
    })
    expect(p).toContain('median of 133 s')
    expect(p).toContain('(130, 133 s)')
    expect(p).toContain('monitor-evidence/green-run.txt')
    expect(p).toContain('a > b 9 s')
    expect(slowPrompt({ cmd: 'make test', medianS: 1, timesS: [1], lineS: 1, limitS: 1, slow: [], files: [] })).toContain(
      'No output of a full run',
    )
  })

  test('flaky tests: each name, and a way to skip one', () => {
    const p = flakyPrompt({ tests: ['sum > adds'], cmds: ['make test'], files: [] })
    expect(p).toContain('sum > adds')
    expect(p).toContain('"skip"')
    expect(p).toContain('No output of a red run')
    expect(flakyPrompt({ tests: ['a'], cmds: ['make e2e'], files: ['monitor-evidence/red-1.txt'] })).toContain('monitor-evidence/red-1.txt')
  })

  test('each prompt asks for a title and an opening sentence in everyday words', () => {
    const prompts = [
      slowPrompt({ cmd: 'make test', medianS: 133, timesS: [133], lineS: 120, limitS: 300, slow: [], files: [] }),
      flakyPrompt({ tests: ['sum > adds'], cmds: ['make test'], files: [] }),
      rewritePrompt({ answer: '{"file": true}', why: 'size: too long' }),
    ]
    for (const p of prompts) {
      expect(p).toContain('"title": "<what gets better, in everyday words')
      expect(p).toContain('"cause": "<first what gets better, in everyday words')
      expect(p).toContain('Use no technical terms of the fix there.')
    }
  })

  test('the second try gives the first answer and why it cannot be filed', () => {
    const p = rewritePrompt({ answer: '{"file": true}', why: 'no-file-paths: names file paths' })
    expect(p).toContain('{"file": true}')
    expect(p).toContain('no-file-paths')
  })
})
