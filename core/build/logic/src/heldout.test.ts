import { expect, test } from 'bun:test'
import {
  applyRefresh,
  binderLimitMs,
  binderPrompt,
  bothSeen,
  capabilityOwner,
  emptyHeldState,
  type HeldStep,
  heldDigestLines,
  heldFailure,
  heldFinalLines,
  installCommand,
  outsideFolder,
  parseBinderReport,
  parseRefresh,
  parseSteps,
  refreshPrompt,
  type StepRun,
  seenText,
  settleSteps,
  staleSteps,
  stepAuthorPrompt,
  versionsFor,
} from './heldout.ts'

const steps: HeldStep[] = [
  { id: 's1', text: 'Given a map\nWhen a card is added\nThen it is listed' },
  { id: 's2', text: 'Given a card\nWhen it is reopened\nThen it is open' },
]

test('the step author answer is read as blocks of Given/When/Then lines, and a block with no Given or no Then is not a step', () => {
  const answer = [
    'Here are the steps:',
    '',
    'Given the map is open',
    'When a card is added',
    'And the user searches for it',
    'Then the card is in the results',
    '',
    '- Given a card',
    '- Then nothing',
    '',
    'When only a when',
    'Then without a given',
    '',
    'Given a given with no then',
  ].join('\n')
  expect(parseSteps(answer)).toEqual([
    { id: 's1', text: 'Given the map is open\nWhen a card is added\nAnd the user searches for it\nThen the card is in the results' },
    { id: 's2', text: 'Given a card\nThen nothing' },
  ])
  expect(parseSteps('nothing here')).toEqual([])
})

test('the step author prompt holds the brief and the cards and no code', () => {
  const prompt = stepAuthorPrompt({
    whatToBuild: 'A person searches.',
    criteria: ['Results show'],
    cards: [
      { id: 'a', title: 'Search', why: 'to find', body: 'The body.' },
      { id: 'b', title: 'Other', why: 'since', body: '' },
    ],
  })
  expect(prompt).toContain('A person searches.')
  expect(prompt).toContain('- Results show')
  expect(prompt).toContain('### #a — Search')
  expect(prompt).toContain('The body.')
  expect(prompt).toContain('no tools')
})

test('the binder report keeps the lines that parse and name a known status', () => {
  const report = parseBinderReport(
    [
      'prose',
      '{"step":"s1","status":"bound","note":"ok"}',
      '{"step":"s2","status":"failed","cause":"missing-feature","note":"no button"}',
      '{"step":"s3","status":"failed","cause":"other"}',
      '{"step":"s4","status":"odd"}',
      '{"status":"bound"}',
      '{not json',
    ].join('\n'),
  )
  expect(report).toEqual([
    { step: 's1', status: 'bound', note: 'ok' },
    { step: 's2', status: 'failed', cause: 'missing-feature', note: 'no button' },
    { step: 's3', status: 'failed', note: '' },
  ])
})

test('the binder prompt names the base setting, the folder, the steps, and whether the setup script exists', () => {
  const fresh = binderPrompt({ steps, hasSetup: false, base: '/b', checkout: '/c' })
  expect(fresh).toContain('$WERK_HELD_BASE')
  expect(fresh).toContain('held-out/setup.sh')
  expect(fresh).toContain('Write one setup script')
  expect(fresh).toContain(steps[0]?.text as string)
  const later = binderPrompt({ steps: [steps[1] as HeldStep], hasSetup: true, base: '/b', checkout: '/c' })
  expect(later).toContain('exists')
  expect(later).not.toContain('Write one setup script')
})

test('the binder time limit grows with the number of steps, and a setting overrides it', () => {
  expect(binderLimitMs(10)).toBeGreaterThan(binderLimitMs(1))
  expect(binderLimitMs(0)).toBeGreaterThan(0)
  expect(binderLimitMs(5, { WERK_HELD_BINDER_LIMIT_MS: '1500' })).toBe(1500)
  expect(binderLimitMs(5, { WERK_HELD_BINDER_LIMIT_MS: 'x' })).toBe(binderLimitMs(5))
})

test('a change outside the binder folder is found from the stored paths, including unusual names, renames and untracked files', () => {
  const status = [
    '?? held-out/a.test.ts',
    ' M held-out/run.sh',
    '?? held-out/café "x".ts',
    ' M core/product.ts',
    'R  held-out/old.ts',
    'core/moved.ts',
    '?? held-outside.txt',
  ].join('\0')
  expect(outsideFolder(status)).toEqual(['core/product.ts', 'core/moved.ts', 'held-outside.txt'])
  expect(outsideFolder('')).toEqual([])
  expect(outsideFolder('R  core/a.ts\0held-out/b.ts\0')).toEqual(['core/a.ts'])
  expect(outsideFolder('?? other/x\0', 'other')).toEqual([])
})

test('what a test saw loses the lines that quote the test source, and is cut to the limit', () => {
  const output = [
    'Error: expect(received).toContain(expected)',
    'Expected: "New card"',
    '> 12 |   await page.click("#add")',
    '     |        ^',
    '    at /tmp/x/held-out/s1.e2e.ts:12:5',
    'see held-out/s1.e2e.ts for more',
    'Received: ""',
  ].join('\n')
  expect(seenText(output)).toBe('Error: expect(received).toContain(expected)\nExpected: "New card"\nReceived: ""')
  const cut = seenText('x'.repeat(100), 10)
  expect(cut).toBe(`${'x'.repeat(10)}\n[cut]`)
})

test('a red step goes back as its text and what the test saw, never anything else', () => {
  const text = heldFailure([{ step: steps[0] as HeldStep, seen: 'it saw nothing' }])
  expect(text).toContain('A held-out step failed.')
  expect(text).toContain('Given a map')
  expect(text).toContain('it saw nothing')
  const two = heldFailure([
    { step: steps[0] as HeldStep, seen: '' },
    { step: steps[1] as HeldStep, seen: 'b' },
  ])
  expect(two).toContain('2 held-out steps failed.')
  expect(two).toContain('(no output)')
})

const green = { result: 'green' } as const
const red = (seen: string) => ({ result: 'red', seen }) as const
const notRun = (note: string) => ({ result: 'not-run', note }) as const

test('a step that is red on the candidate and green on the base proves the test, and a step green on both leaves the gate', () => {
  const first = settleSteps({
    steps,
    state: emptyHeldState(),
    runs: new Map<string, StepRun>([
      ['s1', green],
      ['s2', green],
    ]),
    base: new Map<string, StepRun>([
      ['s1', red('no card')],
      ['s2', green],
    ]),
  })
  expect(first.failure).toBeUndefined()
  expect(first.state.proven).toEqual(['s1'])
  expect(first.state.left.s2).toContain('tests nothing')
  expect(first.lines.map((line) => line.result)).toEqual(['green', 'left'])
  // A later pass skips the base for a proven step, and does not run a step that left.
  const second = settleSteps({ steps, state: first.state, runs: new Map([['s1', green]]), base: new Map() })
  expect(second.lines.map((line) => line.result)).toEqual(['green', 'left'])
})

test('a green step that the base did not run stays green and unproven', () => {
  const settled = settleSteps({ steps: [steps[0] as HeldStep], state: emptyHeldState(), runs: new Map([['s1', green]]), base: new Map() })
  expect(settled.lines).toEqual([{ step: 's1', text: steps[0]?.text as string, result: 'green', note: 'the base commit did not run it' }])
  expect(settled.state.proven).toEqual([])
  const baseFailed = settleSteps({
    steps: [steps[0] as HeldStep],
    state: emptyHeldState(),
    runs: new Map([['s1', green]]),
    base: new Map([['s1', notRun('timed out')]]),
  })
  expect(baseFailed.lines[0]?.result).toBe('green')
})

test('a red step goes back once, and red again on the next pass it leaves the gate', () => {
  const first = settleSteps({ steps, state: emptyHeldState(), runs: new Map([['s1', red('saw X')]]), base: new Map() })
  expect(first.failure).toContain('saw X')
  expect(first.state.red).toEqual(['s1'])
  expect(first.lines[0]?.result).toBe('red')
  const second = settleSteps({ steps, state: first.state, runs: new Map([['s1', red('saw Y')]]), base: new Map() })
  expect(second.failure).toBeUndefined()
  expect(second.state.red).toEqual([])
  expect(second.state.left.s1).toContain('saw Y')
  expect(second.lines[0]).toMatchObject({ result: 'left' })
})

test('a step that turns green after a red pass is cleared of its red mark', () => {
  const first = settleSteps({ steps, state: emptyHeldState(), runs: new Map([['s1', red('x')]]), base: new Map() })
  const second = settleSteps({ steps, state: first.state, runs: new Map([['s1', green]]), base: new Map([['s1', red('')]]) })
  expect(second.state.red).toEqual([])
  expect(second.lines[0]?.result).toBe('green')
})

test('a step that did not run is not run, fails nothing, and is tried again', () => {
  const settled = settleSteps({ steps, state: emptyHeldState(), runs: new Map([['s1', notRun('the binder timed out')]]), base: new Map() })
  expect(settled.failure).toBeUndefined()
  expect(settled.lines.map((line) => [line.result, line.note])).toEqual([
    ['not-run', 'the binder timed out'],
    ['not-run', 'no test was bound for it'],
  ])
  expect(settled.state).toEqual(emptyHeldState())
})

test('the digest lists every step that is not green, with its ticket and the first line of its note', () => {
  const lines = heldDigestLines('app/01', [
    { step: 's1', text: 'Given a\nThen b', result: 'red', note: 'line one\nline two' },
    { step: 's2', text: 'Given c\nThen d', result: 'green', note: '' },
    { step: 's3', text: 'Given e\nThen f', result: 'not-run', note: '' },
    { step: 's4', text: 'Given g\nThen h', result: 'left', note: 'red twice' },
  ])
  expect(lines).toEqual([
    '- app/01 s1 red: Given a Then b (line one)',
    '- app/01 s3 not run: Given e Then f',
    '- app/01 s4 left the gate: Given g Then h (red twice)',
  ])
})

test('the install command comes from the lockfile, and there is none when nothing needs installing', () => {
  expect(installCommand(['package.json', 'bun.lock'])).toEqual(['bun', 'install', '--frozen-lockfile'])
  expect(installCommand(['package.json', 'bun.lockb'])).toEqual(['bun', 'install', '--frozen-lockfile'])
  expect(installCommand(['package.json', 'pnpm-lock.yaml'])).toEqual(['pnpm', 'install', '--frozen-lockfile'])
  expect(installCommand(['package.json', 'yarn.lock'])).toEqual(['yarn', 'install', '--frozen-lockfile'])
  expect(installCommand(['package.json', 'package-lock.json'])).toEqual(['npm', 'ci'])
  expect(installCommand(['package.json'])).toBeUndefined()
  expect(installCommand(['Makefile'])).toBeUndefined()
  expect(installCommand(['package.json', 'bun.lock', 'node_modules'])).toBeUndefined()
})

const brief = { whatToBuild: 'Build it.', criteria: ['It works.'], cards: [{ id: 'a', title: 'A', why: 'because', body: '' }] }

test('a Cards line under a step names the cards the step comes from, and ends the step', () => {
  const parsed = parseSteps('Given a map\nWhen a card is added\nThen it is listed\nCards: #a, b\n\nGiven x\nThen y')
  expect(parsed).toEqual([
    { id: 's1', text: 'Given a map\nWhen a card is added\nThen it is listed', cards: ['a', 'b'] },
    { id: 's2', text: 'Given x\nThen y' },
  ])
})

test('the step author prompt asks for steps about what the ticket builds, a direct entry and a near-miss entry for each new entry point, and a Cards line', () => {
  const prompt = stepAuthorPrompt(brief)
  expect(prompt).toContain('never says that a command, a screen or a route is absent')
  expect(prompt).toContain('a step may say that a command refuses with a given message')
  expect(prompt).toContain('write one step that reaches it directly and one step that reaches a near miss')
  expect(prompt).toContain('an address typed or reloaded in a browser, or a command typed in a shell')
  expect(prompt).toContain('not extra ones')
  expect(prompt).toContain('Cards:')
})

test('a step is stale when a card it was written from has another version now, or is not cited any more, and a step with no record is not', () => {
  const recorded = { s1: { a: 3 }, s2: { b: 5 }, s3: { a: 3, c: 1 } }
  const stale = staleSteps(
    [
      { id: 's1', text: 't' },
      { id: 's2', text: 't' },
      { id: 's3', text: 't' },
      { id: 's4', text: 't' },
    ],
    recorded,
    { a: 4, b: 5, c: 1 },
  )
  expect(stale.map((step) => step.id)).toEqual(['s1', 's3'])
  expect(staleSteps([{ id: 's3', text: 't' }], recorded, { a: 3 }).map((step) => step.id)).toEqual(['s3'])
  expect(versionsFor({ id: 's1', text: 't', cards: ['a', 'z'] }, { a: 4, b: 5 })).toEqual({ a: 4 })
  expect(versionsFor({ id: 's1', text: 't' }, { a: 4, b: 5 })).toEqual({ a: 4, b: 5 })
})

test('a rewrite asks the author for each stale step, and the answer is a new step, a drop, or nothing', () => {
  const prompt = refreshPrompt({ ...brief, steps: [{ id: 's1', text: 'Given old\nThen old' }] })
  expect(prompt).toContain('### s1\nGiven old\nThen old')
  expect(prompt).toContain('or the single word DROP')
  const answer = parseRefresh('### s1\nGiven new\nThen new\nCards: a\n\n### s2\nDROP\n\n### s3\nno step here')
  expect([...answer.keys()]).toEqual(['s1', 's2'])
  expect(answer.get('s1')).toEqual({ id: 's1', text: 'Given new\nThen new', cards: ['a'] })
  expect(answer.get('s2')).toBe('drop')
})

test('a rewrite replaces a stale step with the current versions, a drop removes it, and a step the author left alone stays and is not run', () => {
  const all: HeldStep[] = [
    { id: 's1', text: 'Given old\nThen old', cards: ['a'] },
    { id: 's2', text: 'Given b\nThen b', cards: ['a'] },
    { id: 's3', text: 'Given c\nThen c', cards: ['a'] },
    { id: 's4', text: 'Given d\nThen d', cards: ['b'] },
  ]
  const recorded = { s1: { a: 1 }, s2: { a: 1 }, s3: { a: 1 }, s4: { b: 1 } }
  const done = applyRefresh(
    all,
    all.slice(0, 3),
    new Map<string, HeldStep | 'drop'>([
      ['s1', { id: 's1', text: 'Given new\nThen new' }],
      ['s2', 'drop'],
    ]),
    recorded,
    { a: 2, b: 1 },
  )
  expect(done.steps.map((step) => step.id)).toEqual(['s1', 's3', 's4'])
  expect(done.steps[0]).toEqual({ id: 's1', text: 'Given new\nThen new', cards: ['a'] })
  expect(done.versions).toEqual({ s1: { a: 2 }, s3: { a: 1 }, s4: { b: 1 } })
  expect([...done.unrewritten.keys()]).toEqual(['s3'])
})

test("the binder report keeps the capability a step needs and who builds it, and the owner is an unmerged ticket, the step's own ticket, or unknown", () => {
  const [line] = parseBinderReport('{"step":"s1","status":"unbound","capability":"the export operation","owner":"app/02","note":"n"}')
  expect(line).toMatchObject({ capability: 'the export operation', owner: 'app/02' })
  const others = [{ id: 'app/02' }]
  expect(capabilityOwner(line as NonNullable<typeof line>, others)).toEqual({ kind: 'other', ticket: 'app/02' })
  expect(capabilityOwner({ step: 's1', status: 'unbound', capability: 'x', owner: 'self', note: '' }, others)).toEqual({ kind: 'self' })
  expect(capabilityOwner({ step: 's1', status: 'unbound', capability: 'x', owner: 'app/09', note: '' }, others)).toBeUndefined()
  expect(capabilityOwner({ step: 's1', status: 'unbound', note: '' }, others)).toBeUndefined()
})

test('the binder prompt lists the unmerged tickets as owners, and says a kept test is hidden when the steps are bound again', () => {
  const prompt = binderPrompt({ steps, hasSetup: true, base: '/b', checkout: '/c', others: [{ id: 'app/02', title: 'Export' }], again: true })
  expect(prompt).toContain('- app/02: Export')
  expect(prompt).toContain('"capability"')
  expect(prompt).toContain('write the test from the step text alone')
  expect(binderPrompt({ steps, hasSetup: true, base: '/b', checkout: '/c' })).toContain('There is no other unmerged ticket.')
})

test('a step red after a second binding shows the output of both tests', () => {
  const text = bothSeen('no Rename button', 'no rename icon')
  expect(text).toContain('the kept test saw:\nno Rename button')
  expect(text).toContain('the new test, bound again from the step text, saw:\nno rename icon')
})

test('the final run lines keep the red steps and the not-run steps apart', () => {
  const lines = [
    { step: 's1', text: 'Given a\nThen b', result: 'red' as const, note: 'x\ny' },
    { step: 's2', text: 'Given c\nThen d', result: 'not-run' as const, note: 'timed out' },
  ]
  expect(heldFinalLines('app/01', lines, 'red')).toEqual(['- app/01 s1 red in the final run: Given a Then b (x)'])
  expect(heldFinalLines('app/01', lines, 'not-run')).toEqual(['- app/01 s2 not run in the final run: Given c Then d (timed out)'])
})
