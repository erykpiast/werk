// The report folders on disk (#build-report-local). An I/O module: these are the behaviours
// that break the board if they are wrong, not a coverage number.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { freshReportDir, readReport, reportDirs, reportFile } from './build-report.ts'

let cwd: string
let log: string
const DIR = '.werk/runs/b1/report-1'

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'werk-report-'))
  log = join(cwd, 'pipeline.jsonl')
  const ended = (ticket: string, report?: string) =>
    JSON.stringify({
      seq: 1,
      at: '2026-12-17T00:00:00Z',
      type: 'step.ended',
      payload: { ticket, step: 'pass', pass: 1, pass_end: { green: true, ...(report ? { report } : {}) } },
    })
  writeFileSync(log, `${ended('x/01', DIR)}\n${ended('x/01')}\n${ended('x/02', '.werk/runs/b2/report-1')}\n`)
  mkdirSync(join(cwd, DIR), { recursive: true })
  writeFileSync(join(cwd, DIR, 'report.md'), '# Done\n\n![shot](shot.png)')
  writeFileSync(join(cwd, DIR, 'shot.png'), 'PNG')
  writeFileSync(join(cwd, DIR, 'demo.webm'), 'WEBM')
  mkdirSync(join(cwd, DIR, 'sub'))
})
afterEach(() => rmSync(cwd, { recursive: true, force: true }))

describe('a pass gets a report folder of its own', () => {
  test('the folder is empty, even when an earlier run of the same pass left files', () => {
    const run = join(cwd, 'run')
    const first = freshReportDir(run, 2)
    writeFileSync(join(first, 'old.png'), 'x')
    const again = freshReportDir(run, 2)
    expect(again).toBe(join(run, 'report-2'))
    expect(readdirSync(again)).toEqual([])
  })
})

describe('the board reads only the reports a pass record names', () => {
  test('the folders come from the pass records of one ticket, each once', () => {
    const events = [
      { payload: { pass_end: { report: 'a' } } },
      { payload: { pass_end: {} } },
      { payload: { pass_end: { report: 'a' } } },
      { payload: { pass_end: { report: 'b' } } },
    ] as never
    expect(reportDirs(events)).toEqual(['a', 'b'])
  })

  test('a report reads as its text and the other files of its folder', () => {
    expect(readReport('x/01', DIR, { path: log, cwd })).toEqual({
      dir: DIR,
      text: '# Done\n\n![shot](shot.png)',
      files: ['demo.webm', 'shot.png'],
    })
  })

  test("a folder that no pass of this ticket named is refused, another ticket's too", () => {
    expect(() => readReport('x/01', '.werk/runs/b2/report-1', { path: log, cwd })).toThrow(/no pass of x\/01/)
    expect(() => readReport('x/01', '/etc', { path: log, cwd })).toThrow(/no pass of x\/01/)
  })

  test('a folder whose report is gone reads as no text', () => {
    rmSync(join(cwd, DIR), { recursive: true })
    expect(readReport('x/01', DIR, { path: log, cwd })).toEqual({ dir: DIR, text: null, files: [] })
  })

  test('an artifact is served with its type, and a name with a path or a leading dot is refused', () => {
    expect(reportFile('x/01', DIR, 'shot.png', { path: log, cwd })).toEqual({ bytes: Buffer.from('PNG'), type: 'image/png' })
    expect(reportFile('x/01', DIR, 'demo.webm', { path: log, cwd }).type).toBe('video/webm')
    for (const bad of ['../report.md', 'sub/x', '.hidden', '']) expect(() => reportFile('x/01', DIR, bad, { path: log, cwd })).toThrow()
    expect(() => reportFile('x/01', DIR, 'sub', { path: log, cwd })).toThrow(/no file/)
    expect(existsSync(join(cwd, DIR, 'report.md'))).toBe(true)
  })

  test('a file that could run a script in the page is not served as its own type', () => {
    writeFileSync(join(cwd, DIR, 'x.svg'), '<svg/>')
    writeFileSync(join(cwd, DIR, 'x.html'), '<script></script>')
    expect(reportFile('x/01', DIR, 'x.svg', { path: log, cwd }).type).toBe('application/octet-stream')
    expect(reportFile('x/01', DIR, 'x.html', { path: log, cwd }).type).toBe('application/octet-stream')
  })
})
