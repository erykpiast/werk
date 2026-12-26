import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appendBoard } from './board.ts'
import { boardRoutes } from './board-routes.ts'
import { OUTPUT_TAIL, readStepOutput, readTicketEvents, stepFiles } from './ticket-pipeline-read.ts'

let dir: string
let log: string
let server: Server
let base: string

const line = (seq: number, payload: Record<string, unknown>, type = 'step.ended') =>
  JSON.stringify({ seq, at: '2026-10-29T10:00:00Z', actor: 'agent', type, payload })

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'werk-tpr-'))
  mkdirSync(join(dir, '.werk', 'runs', 'b1'), { recursive: true })
  mkdirSync(join(dir, 'tickets', 'r'), { recursive: true })
  writeFileSync(join(dir, 'tickets', 'r', '01.md'), 'title: One\n\nThe slice.\n\n## Checks\n\n- `make lint`\n')
  writeFileSync(join(dir, '.werk', 'runs', 'b1', 'check-1-1.txt'), 'lint output')
  writeFileSync(join(dir, '.werk', 'runs', 'b1', 'big.txt'), 'x'.repeat(OUTPUT_TAIL + 50))
  log = join(dir, 'pipeline.jsonl')
  writeFileSync(
    log,
    [
      line(1, { build: 'b1', ticket: 'r/01', step: 'build', cap: 5 }, 'step.started'),
      line(2, {
        build: 'b1',
        ticket: 'r/01',
        step: 'check',
        pass: 1,
        name: 'make lint',
        ms: 5,
        result: 'ok',
        code: 0,
        file: '.werk/runs/b1/check-1-1.txt',
      }),
      line(3, { build: 'b1', ticket: 'r/01', step: 'check', pass: 1, name: 'big', ms: 5, result: 'ok', file: '.werk/runs/b1/big.txt' }),
      line(4, { build: 'b1', ticket: 'r/01', step: 'check', pass: 1, name: 'gone', ms: 5, result: 'ok', file: '.werk/runs/b1/gone.txt' }),
      line(5, { build: 'b2', ticket: 'r/02', step: 'build' }, 'step.started'),
      'not json but "ticket":"r/01"',
    ].join('\n') + '\n',
  )
  const boardPath = join(dir, 'board.jsonl')
  appendBoard(
    'ticket.planned',
    { id: 'r/01', run: 'r', file: join(dir, 'tickets', 'r', '01.md'), title: 'One', blockedBy: [] },
    { path: boardPath },
  )
  const routes = boardRoutes({ boardPath, ticketsDir: join(dir, 'tickets'), pipelinePath: log, cwd: dir })
  server = createServer((req, res) => {
    if (!routes.handle(req, res)) res.writeHead(404).end()
  })
  await new Promise<void>((r) => server.listen(0, r))
  base = `http://localhost:${(server.address() as { port: number }).port}`
})

afterAll(() => {
  server?.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('the events of one ticket', () => {
  test('only the ticket own lines are read, and a bad line is skipped', () => {
    expect(readTicketEvents('r/01', log).map((e) => e.seq)).toEqual([1, 2, 3, 4])
    expect(readTicketEvents('r/02', log).map((e) => e.seq)).toEqual([5])
  })
  test('a missing log is an empty ticket', () => {
    expect(readTicketEvents('r/01', join(dir, 'none.jsonl'))).toEqual([])
  })
  test('the files the ticket events name are the only files readable', () => {
    expect(stepFiles(readTicketEvents('r/01', log)).has('.werk/runs/b1/check-1-1.txt')).toBe(true)
  })
})

describe('a step output', () => {
  const opts = () => ({ path: log, cwd: dir })
  test('reads the file a step of the ticket names', () => {
    expect(readStepOutput('r/01', '.werk/runs/b1/check-1-1.txt', opts())).toEqual({ text: 'lint output', cut: 0 })
  })
  test('keeps the end of a long output and says how much it cut', () => {
    const out = readStepOutput('r/01', '.werk/runs/b1/big.txt', opts())
    expect(out.text?.length).toBe(OUTPUT_TAIL)
    expect(out.cut).toBe(50)
  })
  test('a file that is gone is not recorded, not an error', () => {
    expect(readStepOutput('r/01', '.werk/runs/b1/gone.txt', opts())).toEqual({ text: null, cut: 0 })
  })
  test('refuses a file that no step of the ticket names', () => {
    expect(() => readStepOutput('r/01', '/etc/passwd', opts())).toThrow('no step of r/01')
    expect(() => readStepOutput('r/02', '.werk/runs/b1/check-1-1.txt', opts())).toThrow('no step of r/02')
  })
  test('refuses a named file that lies outside the project', () => {
    writeFileSync(log, line(9, { build: 'b', ticket: 'r/01', step: 'check', file: '../../etc/hosts' }) + '\n')
    expect(() => readStepOutput('r/01', '../../etc/hosts', opts())).toThrow('outside the project')
  })
})

describe('the routes', () => {
  test('the pipeline route folds the ticket events, with the ticket checks planned', async () => {
    writeFileSync(
      log,
      line(1, { build: 'b1', ticket: 'r/01', step: 'build', cap: 5 }, 'step.started') +
        '\n' +
        line(2, { build: 'b1', ticket: 'r/01', step: 'build', ms: 1, result: 'green' }) +
        '\n',
    )
    const out = (await (await fetch(`${base}/api/ticket/pipeline?id=r/01`)).json()) as any
    expect(out.id).toBe('r/01')
    expect(out.attempts).toHaveLength(1)
    expect(out.attempts[0].result).toBe('green')
  })
  test('an unknown ticket is a 404 and a bad id a 400', async () => {
    expect((await fetch(`${base}/api/ticket/pipeline?id=r/99`)).status).toBe(404)
    expect((await fetch(`${base}/api/ticket/pipeline?id=nope`)).status).toBe(400)
    expect((await fetch(`${base}/api/ticket/step-output?id=r/01&file=/etc/passwd`)).status).toBe(404)
  })
  test('the output route returns the text of a named file', async () => {
    writeFileSync(log, line(1, { build: 'b1', ticket: 'r/01', step: 'check', file: '.werk/runs/b1/check-1-1.txt' }) + '\n')
    const out = (await (await fetch(`${base}/api/ticket/step-output?id=r/01&file=.werk/runs/b1/check-1-1.txt`)).json()) as any
    expect(out.text).toBe('lint output')
  })
})
