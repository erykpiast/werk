import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, shoot, startWerk, test as base, type Werk, writeFixtureProject } from './support/fixture.ts'

// The drawer of a ticket with builds: the status line, the tabs of the passes, the boxes of a pass and the live log (#ui-board-drawer, #ui-board-pipeline).

const T0 = Date.parse('2026-01-01T00:00:00Z')
const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString()

const board = (type: string, seconds: number, fields: Record<string, unknown>) => ({ type, at: at(seconds), actor: 'fixture', ...fields })
const planned = (id: string, title: string) => board('board:planned', 0, { id, title, blockedBy: [] })
const moved = (id: string, to: string, maker: string, seconds: number, reason = '') => board('board:moved', seconds, { id, to, maker, reason })
const build = (id: string, seconds: number) =>
  board('board:build-started', seconds, { id, run: 'r1', cap: 5, branch: `werk-build/${id.replace('/', '-')}` })

const step = (type: 'started' | 'ended', seconds: number, id: string, fields: Record<string, unknown>) => ({
  type: `pipeline:${type}`,
  at: at(seconds),
  actor: 'fixture',
  run: 'r1',
  step: id,
  ...fields,
})
/** A started and an ended line for one step. */
const span = (id: string, from: number, to: number, start: Record<string, unknown>, end: Record<string, unknown> = {}) => [
  step('started', from, id, start),
  step('ended', to, id, { wallMs: (to - from) * 1000, result: 'green', ...end }),
]
const RED = { result: 'red', gate: 'check', cause: 'code' }

const board_ = [
  // w/01: the first build failed at the types check, the second passed, and the ticket merged.
  planned('w/01', 'A card id in a message opens that card'),
  moved('w/01', 'building', 'trigger', 1),
  build('w/01', 2),
  moved('w/01', 'ready', 'builder-loop', 20),
  moved('w/01', 'building', 'trigger', 30),
  build('w/01', 31),
  moved('w/01', 'merging', 'builder-loop', 60),
  moved('w/01', 'done', 'merge-loop', 70, 'merged'),
  // w/02: parked at its cap on the lint check.
  planned('w/02', 'Export writes one file per order'),
  moved('w/02', 'building', 'trigger', 1),
  build('w/02', 2),
  moved('w/02', 'blocked', 'builder-loop', 90, 'stuck: 5 failed passes use the retry cap'),
  // w/03: two passes, the first failed at the grader, the second at lint.
  planned('w/03', 'A saved filter keeps its order after a reload'),
  moved('w/03', 'building', 'trigger', 1),
  build('w/03', 2),
  board('board:graded', 50, {
    id: 'w/03',
    pass: 1,
    lines: [
      { item: 'card:ui-filter-order', score: 2, gap: 'The order is lost after a reload.', decision: false, regression: false, passed: false },
      { item: 'criterion-1', score: 5, gap: '', decision: false, regression: false, passed: true },
    ],
    missing: [],
  }),
  moved('w/03', 'ready', 'builder-loop', 120),
  // w/04: a builder runs now, and its session log is written while the page is open.
  planned('w/04', 'Builds right now'),
  moved('w/04', 'building', 'trigger', 1),
  build('w/04', 2),
  board('board:session-started', 3, { id: 'w/04', session: 's-w04', pid: process.pid, log: 'transcripts/live.jsonl' }),
]

const PASS = (n: number) => ({ kind: 'pass', parent: 'w-01.b1', pass: n })
const pipeline = [
  ...span('w-01.b1', 2, 20, { kind: 'build' }, { result: 'red', gate: 'build', cause: 'code' }),
  ...span('w-01.b1.p1', 3, 19, PASS(1), RED),
  ...span('w-01.b1.p1.check-types', 5, 15, { kind: 'check', label: 'make types', parent: 'w-01.b1.p1', pass: 1 }, RED),
  ...span('w-01.b2', 31, 60, { kind: 'build' }),
  ...span('w-01.b2.p1', 32, 59, { kind: 'pass', parent: 'w-01.b2', pass: 1 }),
  ...span('w-01.b2.p1.check-types', 33, 40, { kind: 'check', label: 'make types', parent: 'w-01.b2.p1', pass: 1 }),

  ...span('w-02.b1', 2, 90, { kind: 'build' }, { result: 'red', gate: 'build', cause: 'code' }),
  ...span('w-02.b1.p1', 3, 20, { kind: 'pass', parent: 'w-02.b1', pass: 1 }),
  ...span('w-02.b1.p2', 21, 80, { kind: 'pass', parent: 'w-02.b1', pass: 2 }, RED),
  ...span('w-02.b1.p2.check-lint', 25, 70, { kind: 'check', label: 'make lint', parent: 'w-02.b1.p2', pass: 2 }, RED),

  ...span('w-03.b1', 2, 120, { kind: 'build' }),
  ...span('w-03.b1.p1', 3, 60, { kind: 'pass', parent: 'w-03.b1', pass: 1 }, { result: 'red', gate: 'grader', cause: 'judge' }),
  ...span('w-03.b1.p1.agent', 4, 10, { kind: 'agent', label: 'builder pass 1', parent: 'w-03.b1.p1', pass: 1 }),
  // Two checks that ran at the same time.
  ...span('w-03.b1.p1.check-types', 11, 20, { kind: 'check', label: 'make types', parent: 'w-03.b1.p1', pass: 1 }),
  ...span('w-03.b1.p1.check-lint', 12, 21, { kind: 'check', label: 'make lint', parent: 'w-03.b1.p1', pass: 1 }),
  ...span(
    'w-03.b1.p1.grade',
    30,
    50,
    { kind: 'grade', label: 'grade', parent: 'w-03.b1.p1', pass: 1 },
    { result: 'red', gate: 'grader', cause: 'judge' },
  ),
  ...span('w-03.b1.p2', 61, 110, { kind: 'pass', parent: 'w-03.b1', pass: 2 }, RED),
  ...span('w-03.b1.p2.agent', 62, 70, { kind: 'agent', label: 'builder pass 2', parent: 'w-03.b1.p2', pass: 2 }),
  // Pass 2 stops at lint, so its types check and its grader never start.
  ...span('w-03.b1.p2.check-lint', 71, 80, { kind: 'check', label: 'make lint', parent: 'w-03.b1.p2', pass: 2 }, RED),

  step('started', 2, 'w-04.b1', { kind: 'build' }),
  step('started', 3, 'w-04.b1.p1', { kind: 'pass', parent: 'w-04.b1', pass: 1 }),
  step('started', 4, 'w-04.b1.p1.agent', { kind: 'agent', label: 'builder pass 1', parent: 'w-04.b1.p1', pass: 1 }),
]

const live = (text: string) => `${JSON.stringify({ at: at(100), type: 'text', text })}\n`

let a: Awaited<ReturnType<typeof startWerk>>
const test = base.extend<{ passes: Werk }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures that a function needs from its first parameter, which must be an object pattern.
  passes: async ({}, use) => use(a.werk),
})
test.beforeAll(async () => {
  a = await startWerk((dir) => {
    writeFixtureProject(dir)
    const lines = (events: Record<string, unknown>[]) => `${events.map((event) => JSON.stringify(event)).join('\n')}\n`
    writeFileSync(join(dir, '.werk', 'board.jsonl'), lines(board_))
    writeFileSync(join(dir, '.werk', 'pipeline.jsonl'), lines(pipeline))
    mkdirSync(join(dir, '.werk', 'transcripts'), { recursive: true })
    writeFileSync(join(dir, '.werk', 'transcripts', 'live.jsonl'), live('first line of the builder'))
  })
})
test.afterAll(async () => {
  await a.stop()
})

test('a ticket whose first build failed and second passed shows the tabs 1 - 1 in red and 2 - 1 in green, with 2 - 1 selected and a green line', async ({
  page,
  passes,
}) => {
  await page.goto(`${passes.url}/board/w/01`)
  const drawer = page.locator('[data-drawer="w/01"]')
  await expect(drawer.locator('[data-pass-tab="1 - 1"]')).toHaveAttribute('data-tab-state', 'failed')
  await expect(drawer.locator('[data-pass-tab="2 - 1"]')).toHaveAttribute('data-tab-state', 'passed')
  await expect(drawer.locator('[data-pass-tab="2 - 1"]')).toHaveAttribute('aria-selected', 'true')
  await expect(drawer.locator('[data-status-line]')).toHaveAttribute('data-tone', 'done')
  await expect(drawer.locator('[data-text="status-detail"]')).toContainText('Merged')
  await drawer.locator('[data-pass-tab="1 - 1"]').click()
  await drawer.locator('[data-box="types"]').click()
  await expect(drawer.locator('[data-text="gate-cause"]')).toHaveText('Gate check, cause code')
  await shoot(page, 'board drawer two builds')
})

test('a ticket parked at its cap shows a red line that names the pass, the gate and the check', async ({ page, passes }) => {
  await page.goto(`${passes.url}/board/w/02`)
  const line = page.locator('[data-drawer="w/02"] [data-status-line]')
  await expect(line).toHaveAttribute('data-tone', 'failed')
  await expect(line.locator('[data-text="status"]')).toHaveText('Failed at 1 - 2: check lint red')
  await expect(line.locator('[data-text="status-detail"]')).toContainText('Gate: check.')
  await expect(line.locator('[data-text="status-detail"]')).toContainText('stuck: 5 failed passes use the retry cap')
  await shoot(page, 'board drawer failed')
})

test('two checks that ran at the same time share one column, a step that never started is dashed, and the grader box shows each card with its score and comment', async ({
  page,
  passes,
}) => {
  await page.goto(`${passes.url}/board/w/03`)
  const drawer = page.locator('[data-drawer="w/03"]')
  await drawer.locator('[data-pass-tab="1 - 1"]').click()
  await expect(drawer.locator('[data-column-index="1"] [data-box]')).toHaveText([/types/, /lint/])
  await drawer.locator('[data-box="Grader"]').click()
  const card = drawer.locator('[data-grade-line="card:ui-filter-order"]')
  await expect(card).toContainText('#ui-filter-order')
  await expect(card).toContainText('2 of 5')
  await expect(card).toContainText('The order is lost after a reload.')
  await shoot(page, 'board drawer grader')

  await drawer.locator('[data-pass-tab="1 - 2"]').click()
  await expect(drawer.locator('[data-box="types"]')).toHaveAttribute('data-box-state', 'never-started')
  await expect(drawer.locator('[data-box="Grader"]')).toHaveAttribute('data-box-state', 'never-started')
  expect(await drawer.locator('[data-box="Grader"]').evaluate((box) => getComputedStyle(box).borderStyle)).toBe('dashed')
})

test('a building ticket shows its live log lines as the builder writes them', async ({ page, passes }) => {
  await page.goto(`${passes.url}/board/w/04`)
  const log = page.locator('[data-drawer="w/04"] [data-log]')
  await expect(log).toContainText('says: first line of the builder')
  await expect(page.locator('[data-drawer="w/04"] [data-status-line]')).toContainText('Building 1 - 1: implement')
  appendFileSync(join(a.werk.dir, '.werk', 'transcripts', 'live.jsonl'), live('second line of the builder'))
  await expect(log).toContainText('says: second line of the builder')
})

test('the log hides the rail and doubles its height, and the choice survives a reload', async ({ page, passes }) => {
  await page.goto(`${passes.url}/board/w/04`)
  const log = page.locator('[data-drawer="w/04"] [data-log]')
  const before = (await log.boundingBox())?.height ?? 0
  await page.locator('[data-action="wide-log"]').click()
  await expect(page.locator('[data-rail="folded"]')).toBeVisible()
  await expect.poll(async () => (await log.boundingBox())?.height ?? 0).toBeGreaterThan(before * 1.9)
  await page.reload()
  await expect(page.locator('[data-rail="folded"]')).toBeVisible()
  await expect(log).toHaveAttribute('data-log-wide', '')
  await page.locator('[data-action="wide-log"]').click()
  await expect(page.locator('[data-rail="open"]')).toBeVisible()
})
