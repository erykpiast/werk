import { describe, expect, test } from 'bun:test'
import { md } from '../web/md.js'
import {
  ago,
  bannerHTML,
  blocksOf,
  boxDefault,
  buildHTML,
  decisionsHTML,
  defaultSel,
  detailHTML,
  esc,
  keepSel,
  miniHTML,
  noBuildHTML,
  pipelineHTML,
  reportBody,
  reportFileUrl,
  reportHTML,
  reportOf,
  rowsOf,
  rowState,
  stateOfTicket,
  statusOf,
  tabsHTML,
  wall,
} from '../web/ticket-view.js'

const box = (key: string, state: string, extra: Record<string, unknown> = {}) => ({ key, kind: 'check', label: key, state, ...extra })
const pass = (n: number, boxes: any[], extra: Record<string, unknown> = {}) => ({
  pass: n,
  green: null,
  notes: [],
  boxes,
  columns: [{ title: 'Checks', keys: boxes.map((b) => b.key) }],
  ...extra,
})
const pipe = (passes: any[], result = 'running', extra = {}) => ({ id: 'x/01', attempts: [{ n: 1, build: 'b', result, passes, ...extra }] })
const T = (o: Record<string, unknown> = {}) => ({
  id: 'x/01',
  title: 'A title',
  column: 'ready',
  since: new Date(Date.now() - 3 * 3600e3).toISOString(),
  live: false,
  passes: 0,
  openBlockers: [],
  blockedBy: [],
  text: {},
  ...o,
})
const tickets = (...ts: any[]) => new Map(ts.map((t) => [t.id, t]))

describe('formats', () => {
  test('wall time and age read plainly', () => {
    expect(wall(undefined)).toBe('')
    expect(wall(517)).toBe('0.5s')
    expect(wall(21000)).toBe('21s')
    expect(wall(192000)).toBe('3m 12s')
    expect(ago(5 * 60e3)).toBe('5 min')
    expect(ago(3 * 3600e3)).toBe('3 h')
    expect(ago(3 * 86400e3)).toBe('3 days')
    expect(esc('<a>"&')).toBe('&lt;a&gt;&quot;&amp;')
  })
})

describe('the status line says what the ticket is doing', () => {
  test('building: the running stage and the pass before it', () => {
    const p = pipe([
      pass(1, [box('a', 'fail')], { green: false, short: 'tests red' }),
      pass(2, [box('t', 'run', { label: 'Tests' }), box('g', 'run', { label: 'Grader' })]),
    ])
    const s = statusOf(T({ column: 'building', live: true }), p)
    expect(s.st).toBe('run')
    expect(s.sent).toBe('Running 1 - 2: tests and grader running')
    expect(s.sub).toContain('1 - 1 stopped: tests red')
    expect(s.sub).toContain('run together')
  })
  test('building with no step yet, or with no session alive', () => {
    expect(statusOf(T({ column: 'building', live: true }), null).sent).toContain('first pass begins')
    expect(statusOf(T({ column: 'building' }), null).st).toBe('wait')
    expect(statusOf(T({ column: 'building', live: true }), pipe([pass(1, [box('a', 'pass')])])).sent).toContain('between steps')
    expect(statusOf(T({ column: 'building' }), pipe([pass(1, [box('a', 'pass')])])).sent).toContain('no session is running')
  })
  test('blocked: each blocker with its own state', () => {
    const a = T({ id: 'x/02', column: 'building', passes: 2 })
    const b = T({ id: 'x/03', column: 'ready' })
    const s = statusOf(T({ column: 'blocked', openBlockers: ['x/02', 'x/03'], blockedBy: ['x/02', 'x/03'] }), null, {
      tickets: tickets(a, b),
    })
    expect(s.st).toBe('wait')
    expect(s.sent).toBe('Blocked by x/02, x/03')
    expect(s.sub).toContain('x/02 is building, pass 2')
    expect(s.sub).toContain('x/03 is queued')
    expect(statusOf(T({ column: 'blocked', openBlockers: ['x/9'] }), null).sub).toContain('not on the board')
    expect(statusOf(T({ column: 'blocked', heldBy: 'set check', reason: 'because' }), null).sent).toContain('set check')
    // Nothing blocks it, so it does not start by itself. A person must act.
    expect(statusOf(T({ column: 'blocked' }), null)).toMatchObject({ st: 'you', sent: 'Parked: a person must act' })
    expect(stateOfTicket(T({ column: 'blocked' }), null)).toBe('you')
    expect(stateOfTicket(T({ column: 'blocked', openBlockers: ['x/02'] }), null)).toBe('wait')
  })
  test('failed: the failed pass, its gate, the cause and the earlier pass', () => {
    const p = pipe(
      [
        pass(1, [box('l', 'fail')], { green: false, short: 'lint red' }),
        pass(2, [box('g', 'fail')], {
          green: false,
          short: 'grader gap on #c1',
          fail: { gate: 'checks + grader', why: 'c1 scored 2 of 5', cause: { cause: 'spec-gap', why: 'silent' } },
        }),
      ],
      'cap',
      { cap: 5 },
    )
    const s = statusOf(T(), p, { ref: (c: string) => `<a>#${c}</a>` })
    expect(s.st).toBe('fail')
    expect(s.sent).toBe('Failed at 1 - 2: grader gap on <a>#c1</a>')
    expect(s.sub).toContain('stopped at its cap of 5')
    expect(s.sub).toContain('Gate: checks + grader')
    expect(s.sub).toContain('Named cause: spec-gap')
    expect(s.sub).toContain('1 - 1 stopped: lint red')
    expect(stateOfTicket(T(), p)).toBe('fail')
    const none = statusOf(T(), pipe([pass(1, [box('l', 'fail')], { green: false, short: 'x' })], 'cap'))
    expect(none.sub).toContain('nothing ran after it')
  })
  test('a failed last build with no recorded pass, and a plain ready ticket', () => {
    expect(statusOf(T({ lastEnd: 'cap' }), null).st).toBe('fail')
    expect(statusOf(T({ canTrigger: true }), null).sub).toContain('start button')
    expect(statusOf(T(), null).sent).toBe('Ready to start')
  })
  test('the reason of the last move is on the second line, once', () => {
    expect(statusOf(T({ reason: 'the build refused: no ticket file' }), null).sub).toContain('the build refused: no ticket file')
    const s = statusOf(T({ column: 'blocked', reason: 'held' }), null).sub
    expect(s.match(/held/g)).toHaveLength(1)
  })
  test('done and merging', () => {
    const done = statusOf(T({ column: 'done', lastMerge: { green: true, commit: '8a0d0e1eb4' } }), pipe([], 'green'))
    expect(done.sent).toBe('Done: merged at 8a0d0e1e')
    expect(statusOf(T({ column: 'done', passes: 1 }), null).sub).toBe('1 run of the agent.')
    expect(statusOf(T({ column: 'merging', lastMerge: { green: false } }), null).sub).toContain('red')
    expect(statusOf(T({ column: 'merging' }), null).sent).toContain('Merging')
  })
  test('the banner counts up while building and says how long ago otherwise', () => {
    expect(bannerHTML(T({ column: 'building', live: true }), null)).toContain('data-since')
    expect(bannerHTML(T(), null)).toContain('ready 3 h ago')
  })
})

describe('the dependency graph', () => {
  test('blocked by, this ticket, blocks; each with a state', () => {
    const a = T({ id: 'x/02', column: 'done', blockedBy: [] })
    const b = T({ id: 'x/03', column: 'building', passes: 1, blockedBy: ['x/01'] })
    const me = T({ blockedBy: ['x/02'], column: 'blocked' })
    const all = tickets(a, b, me)
    expect(blocksOf('x/01', all)).toEqual(['x/03'])
    const html = miniHTML(me, all)
    expect(html).toContain('st-pass')
    expect(html).toContain('st-run')
    expect(html).toContain('x/02: done')
    expect(miniHTML(T(), tickets(T()))).toContain('none')
  })

  test('a soft order is one line under the graph, and no blocker', () => {
    const other = T({ id: 'x/02', column: 'building', passes: 2 })
    const html = miniHTML(T({ after: ['x/02'] }), tickets(other))
    expect(html).toContain('Builds after, when it can (blocks nothing): x/02: building, pass 2')
    expect(html).not.toContain('data-ticket="x/02"')
    expect(miniHTML(T(), tickets(T()))).not.toContain('Builds after')
  })
})

describe('tabs, boxes and details', () => {
  const p = pipe(
    [
      pass(
        1,
        [
          box('impl', 'pass', { ms: 3000 }),
          box('check:lint', 'fail', {
            label: 'lint',
            ms: 500,
            fail: { gate: 'static checks', why: 'make lint failed' },
            detail: { kind: 'check', cmd: 'make lint', code: 1, outputFile: 'f.txt' },
          }),
          box('later', 'idle'),
        ],
        { green: false },
      ),
    ],
    'cap',
  )
  test('a default selection opens the last red box, then a running one, then the builder', () => {
    expect(defaultSel(p)).toEqual({ p: 0, k: 'check:lint' })
    expect(defaultSel(pipe([pass(1, [box('a', 'pass'), box('b', 'run')])]))).toEqual({ p: 0, k: 'b' })
    expect(defaultSel(pipe([pass(1, [box('impl', 'pass')])]))).toEqual({ p: 0, k: 'impl' })
    expect(defaultSel(null)).toBeNull()
    expect(keepSel(p, { p: 0, k: 'impl' })).toEqual({ p: 0, k: 'impl' })
    expect(keepSel(p, { p: 4, k: 'x' })).toEqual({ p: 0, k: 'check:lint' })
  })
  test('one tab per row, named "B - P" across builds, coloured by the row state, no words', () => {
    const two = {
      attempts: [
        { n: 1, result: 'cap', passes: [pass(1, [box('a', 'fail')], { green: false }), pass(2, [box('a', 'fail')], { green: false })] },
        { n: 2, result: 'green', passes: [pass(1, [box('a', 'pass')], { green: true })] },
        { n: 3, result: 'running', passes: [pass(1, [box('a', 'run')])] },
      ],
    }
    expect(rowsOf(two).map((r: any) => r.label)).toEqual(['1 - 1', '1 - 2', '2 - 1', '3 - 1'])
    const html = tabsHTML(two, { p: 2, k: 'a' })
    expect(html).toContain('data-row="3"')
    expect(html.match(/class="tab st-(\w+)/g)).toEqual([
      'class="tab st-fail',
      'class="tab st-fail',
      'class="tab st-pass',
      'class="tab st-run',
    ])
    expect(html.match(/newrun/g)).toHaveLength(2)
    expect(html).toContain('tab st-pass newrun on')
    expect(tabsHTML(null, null)).toBe('')
    expect(rowState(pass(1, [box('a', 'idle')]))).toBe('idle')
    expect(/attempt|\bpass\b|build/i.test(html.replace(/st-pass/g, ''))).toBe(false)
    expect(defaultSel(two)).toEqual({ p: 3, k: 'a' })
    expect(boxDefault(two, 1)).toEqual({ p: 1, k: 'a' })
  })
  test('the default opens the running row, else the last one', () => {
    const rows = (a: any, b: any) => ({ attempts: [{ n: 1, result: 'x', passes: [pass(1, a), pass(2, b)] }] })
    expect(defaultSel(rows([box('r', 'run')], [box('f', 'fail')]))?.p).toBe(0)
    expect(defaultSel(rows([box('f', 'fail')], [box('impl', 'pass')]))).toEqual({ p: 1, k: 'impl' })
  })
  test('the selected tab draws only its row; an idle box is dashed and not focusable', () => {
    const html = pipelineHTML(p, { p: 0, k: 'check:lint' })
    expect(html).toContain('class="box st-fail sel"')
    expect(html).toContain('st-idle')
    expect(html).toContain('tabindex="-1"')
    expect(html.match(/class="lane"/g)).toHaveLength(1)
    expect(pipelineHTML(null, null)).toBe('')
    expect(pipelineHTML(p, { p: 5, k: 'x' })).toBe('')
  })
  test('a running box counts up from its start', () => {
    const r = pipe([pass(1, [box('a', 'run', { startedAt: '2026-10-29T10:00:00Z' })])])
    expect(pipelineHTML(r, { p: 0, k: 'a' })).toContain('data-since="2026-10-29T10:00:00Z"')
  })
  test('a red check shows its gate, its cause, and its output once read', () => {
    const open = detailHTML(p, { p: 0, k: 'check:lint' }, { outputs: new Map() })
    expect(open).toContain('Gate: <b>static checks</b>')
    expect(open).toContain('No cause named')
    expect(open).toContain('Loading the output')
    const read = detailHTML(p, { p: 0, k: 'check:lint' }, { outputs: new Map([['f.txt', { text: 'error: <x>', cut: 5 }]]) })
    expect(read).toContain('error: &lt;x&gt;')
    expect(read).toContain('5 characters cut')
    expect(detailHTML(p, { p: 0, k: 'check:lint' }, { outputs: new Map([['f.txt', { text: null, cut: 0 }]]) })).toContain('not recorded')
    expect(detailHTML(p, { p: 0, k: 'check:lint' }, { outputs: new Map([['f.txt', 'error']]) })).toContain('not recorded')
    expect(detailHTML(p, { p: 0, k: 'later' }, {})).toContain('Not started')
    expect(detailHTML(p, null, {})).toBe('')
  })
  test('a check with no output file says not recorded', () => {
    const q = pipe([pass(1, [box('c', 'pass', { detail: { kind: 'check', cmd: 'x', code: 0 } })])])
    expect(detailHTML(q, { p: 0, k: 'c' }, {})).toContain('not recorded')
  })
  test('the grader shows each card against the gate, and says not recorded without scores', () => {
    const g = (lines: any) => pipe([pass(1, [box('grader', 'fail', { label: 'Grader', detail: { kind: 'grader', gate: 3, lines } })])])
    const html = detailHTML(
      g([
        { card: 'c1', score: 2, gap: 'no test', regression: true },
        { card: 'criterion-2', score: 5, gap: '' },
        { card: 'scope-line', score: 4, gap: 'x' },
        { card: 'unrecorded-decision', score: 1, gap: '', missing: true },
      ]),
      { p: 0, k: 'grader' },
      { ref: (c: string) => `<a>${c}</a>` },
    )
    expect(html).toContain('gate 3 of 5')
    expect(html).toContain('<a>c1</a>')
    expect(html).toContain('Criterion 2')
    expect(html).toContain('Scope')
    expect(html).toContain('Unrecorded decision')
    expect(html).toContain('regression')
    expect(html).toContain('no gap named')
    expect(detailHTML(g(null), { p: 0, k: 'grader' }, {})).toContain('not recorded')
    expect(detailHTML(g([]), { p: 0, k: 'grader' }, {})).toContain('Nothing to grade')
  })
  test('a reviewer shows its findings with severity', () => {
    const r = (findings: any, error?: string) =>
      pipe([pass(1, [box('review:tests', 'pass', { label: 'Tests', detail: { kind: 'review', area: 'tests', findings, error } })])])
    const html = detailHTML(
      r([
        { severity: 'HIGH', impact: 'weak', file: 'a.ts', line: 3, fix: 'fix it' },
        { severity: 'LOW', impact: 'nit' },
      ]),
      { p: 0, k: 'review:tests' },
      {},
    )
    expect(html).toContain('sev major')
    expect(html).toContain('sev note')
    expect(html).toContain('a.ts:3')
    expect(html).toContain('Fix: fix it')
    expect(detailHTML(r([], 'boom'), { p: 0, k: 'review:tests' }, {})).toContain('No findings')
    expect(detailHTML(r(null), { p: 0, k: 'review:tests' }, {})).toContain('not recorded')
  })
  test('the builder box shows cost, the cause it named, and what is not recorded', () => {
    const i = pipe([
      pass(
        1,
        [
          box('impl', 'pass', {
            label: 'Implement',
            detail: {
              kind: 'impl',
              costUsd: 1.234,
              turns: 4,
              tokens: { output: 99 },
              commit: 'abcdef123456',
              result: 'ok',
              error: 'oops',
              causeOfLast: { cause: 'builder-error', why: 'w' },
              decision: 'd',
              transcript: 't.jsonl',
            },
          }),
        ],
        { notes: ['a note'] },
      ),
    ])
    const html = detailHTML(i, { p: 0, k: 'impl' }, {})
    expect(html).toContain('$1.23')
    expect(html).toContain('abcdef12')
    expect(html).toContain('builder-error')
    expect(html).toContain('The files this pass changed and the builder’s summary: not recorded')
    expect(html).toContain('a note')
  })
  test('a running or waiting box says so', () => {
    const r = pipe([
      pass(1, [
        box('grader', 'run', { label: 'Grader', startedAt: '2026-10-29T10:00:00Z', detail: { kind: 'grader', gate: 3, lines: null } }),
        box('review:x', 'wait', { note: 'later', detail: { kind: 'review', area: 'x', findings: null } }),
      ]),
    ])
    expect(detailHTML(r, { p: 0, k: 'grader' }, {})).toContain('Running for')
    expect(detailHTML(r, { p: 0, k: 'review:x' }, {})).toContain('later')
  })
})

describe('the build section', () => {
  test('with no row it explains why', () => {
    expect(noBuildHTML(T(), false)).toContain('Loading')
    expect(noBuildHTML(T({ column: 'blocked', openBlockers: ['x/2', 'x/3'] }), true)).toContain('waits for x/2 and x/3')
    expect(noBuildHTML(T({ passes: 2 }), true)).toContain('not recorded')
    expect(noBuildHTML(T(), true)).toContain('Nothing has run')
    expect(buildHTML(T(), { attempts: [] }, { sel: null })).toContain('Nothing has run')
  })
  test('with rows it holds tabs, the pipeline and the details', () => {
    const p = pipe([pass(1, [box('impl', 'pass')])], 'green')
    const html = buildHTML(T(), p, { sel: { p: 0, k: 'impl' } })
    expect(html).toContain('class="tabs"')
    expect(html).toContain('class="pipe"')
    expect(html).toContain('class="detail"')
  })
})

describe('the report under the pass details (#ui-board-report)', () => {
  const two = () => ({
    id: 'x/01',
    attempts: [
      {
        n: 1,
        build: 'b1',
        result: 'cap',
        passes: [pass(1, [box('impl', 'pass')], { report: 'r/b1/report-1' }), pass(2, [box('impl', 'fail')])],
      },
      { n: 2, build: 'b2', result: 'green', passes: [pass(1, [box('impl', 'fail')])] },
    ],
  })

  test('the newest pass that wrote a report gives it, in any build', () => {
    expect(reportOf(two())).toEqual({ dir: 'r/b1/report-1', label: '1 - 1' })
    expect(reportOf(pipe([pass(1, [box('impl', 'pass')])]))).toBeNull()
  })

  test('it shows under the details, and says when no pass wrote one', () => {
    const html = buildHTML(
      T(),
      two(),
      { sel: { p: 0, k: 'impl' } },
      { reports: new Map([['r/b1/report-1', { text: 'Done.', files: [] }]]) },
    )
    expect(html.indexOf('class="detail"')).toBeLessThan(html.indexOf('class="tv-report"'))
    expect(html).toContain('Report · 1 - 1')
    expect(html).toContain('Done.')
    expect(buildHTML(T(), pipe([pass(1, [box('impl', 'pass')])]), { sel: null })).toContain('no pass has written one yet')
  })

  test('it says when it loads, and when its file is gone', () => {
    const rep = { dir: 'd', label: '1 - 1' }
    expect(reportHTML('x/01', rep, undefined)).toContain('Loading the report')
    expect(reportHTML('x/01', rep, 'error')).toContain('not recorded')
    expect(reportHTML('x/01', rep, { text: null, files: [] })).toContain('not recorded')
  })

  test('a link to a file of the folder goes to the artifact route, and a recording plays in place', () => {
    const render = (s: string) => md(s)
    const { html, linked } = reportBody('![shot](./a.png) ![rec](demo.webm) ![away](https://x.y/b.png) ![missing](c.png)', {
      id: 'x/01',
      dir: 'r/d',
      files: ['a.png', 'demo.webm', 'extra.mp4'],
      render,
    })
    expect([...linked].sort()).toEqual(['a.png', 'demo.webm'])
    expect(html).toContain(`<img src="${reportFileUrl('x/01', 'r/d', 'a.png').replace(/&/g, '&amp;')}"`)
    expect(html).toContain('<video controls preload="metadata" src="')
    // A plain link to a recording plays in place too.
    const plain = reportBody('[the demo](demo.webm)', { id: 'x/01', dir: 'r/d', files: ['demo.webm'], render })
    expect(plain.html).toContain('<video controls preload="metadata" src="')
    expect(html).toContain('https://x.y/b.png')
    // A link to a file the folder does not hold is left as it was written.
    expect(html).toContain('![missing](c.png)')
    const all = reportHTML(
      'x/01',
      { dir: 'r/d', label: '1 - 2' },
      { text: '![shot](a.png)', files: ['a.png', 'extra.mp4', 'log.txt', 'more.png'] },
    )
    expect(all).toContain('class="tv-artifacts"')
    expect(all).toContain('<figcaption>extra.mp4</figcaption>')
    expect(all).toContain('<figcaption>more.png</figcaption>')
    expect(all).toContain('>log.txt</a>')
    expect(all).not.toContain('<figcaption>a.png</figcaption>')
    // Under a project's own address, every artifact address carries its prefix.
    const scoped = reportHTML(
      'x/01',
      { dir: 'r/d', label: '1 - 2' },
      { text: '![shot](a.png)', files: ['a.png', 'more.png'] },
      { render, base: '/p/demo' },
    )
    expect(scoped.match(/src="\/p\/demo\/api\/ticket\/report-file\?/g)).toHaveLength(2)
  })
})

describe('the decisions made by the agent (#build-agent-decisions)', () => {
  const d = (o: Record<string, unknown> = {}) => ({
    ticket: 'x/01',
    decision: 'd1',
    question: 'Where does the list live?',
    rule: 'The list lives in one file.',
    options: [
      { label: 'One file', why: 'simplest' },
      { label: 'A database', why: 'more parts' },
    ],
    chosen: 'One file',
    reason: 'Smallest change.',
    by: 'builder',
    pass: 2,
    ...o,
  })

  test('each decision reads like a card: rule, reason, question, the options with the chosen one ticked', () => {
    const html = decisionsHTML([d()])
    expect(html).toContain('<div class="ad-title">The list lives in one file.</div>')
    expect(html).toContain('Smallest change.')
    expect(html).toContain('It answers:</span> Where does the list live?')
    expect(html).toContain('<li class="chosen"><span class="ad-mark">✓</span> One file')
    expect(html).toContain('by the builder · pass 2 · not on the map yet')
  })

  test('a decision in an amend names it, and one with no card gives the reason', () => {
    expect(decisionsHTML([d({ card: 'kid', amend: true })])).toContain('in a proposed amend of #kid')
    expect(decisionsHTML([d({ noCard: 'A fact of the code.' })])).toContain('no card: A fact of the code.')
  })

  test('a carded decision links its card, a plan list names the ticket, and a question for the person stands out', () => {
    const html = decisionsHTML([d({ card: 'kid-list', by: 'arbiter', blocking: true })], { ticketOf: true })
    expect(html).toContain('x/01 · by the arbiter · pass 2 · proposed as #kid-list')
    expect(html).toContain('agent-dec blocking')
    expect(html).toContain('question for you')
    const replaced = decisionsHTML([d({ by: 'arbiter', source: 'heldout', blocking: true, superseded: 'a card settles it' })])
    expect(replaced).toContain('replaced by a later verdict on the step')
    expect(replaced).not.toContain('question for you')
    expect(replaced).not.toContain('agent-dec blocking')
    expect(decisionsHTML([])).toBe('')
  })
})
