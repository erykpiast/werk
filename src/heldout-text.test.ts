import { describe, expect, test } from 'bun:test'
import { firstDecision } from './decision-pass.ts'
import {
  authorPrompt,
  countRed,
  writerClashes,
  writerGroups,
  parseReds,
  redAgain,
  redPrint,
  reviewPrompt,
  keptAfter,
  keptAfterRebind,
  parseRebound,
  reboundFile,
  REBOUND_FILE,
  testFiles,
  parseCommands,
  parseKept,
  splitBound,
  stepPrint,
  binderPrompt,
  BOUND_DIR,
  changedPaths,
  changedSources,
  contradictionPrompt,
  decisionStepText,
  diagnosisPrompt,
  parseDiagnosis,
  followUpText,
  judgedRewritePrompt,
  splitSteps,
  heldoutDir,
  holdFile,
  NO_STEPS,
  parseContradictions,
  parseSteps,
  parseVerdicts,
  rewritePrompt,
  sourcesFile,
  stepName,
  stepsFile,
} from './heldout-text.ts'
import type { ParsedTicket } from './ticket.ts'

describe('held-out steps (#val-heldout-steps)', () => {
  test('splits an answer into scenarios, names an unnamed one, and drops a block with no Then', () => {
    const steps = parseSteps(
      'Here you go:\n```gherkin\nGiven a\nWhen b\nThen c\nGiven d\nWhen e\nThen f\n\nScenario: named\nGiven x\nAnd y\nThen z\n\nGiven only a given\n```',
    )
    expect(steps).toEqual([
      'Scenario: When b\nGiven a\nWhen b\nThen c',
      'Scenario: When e\nGiven d\nWhen e\nThen f',
      'Scenario: named\nGiven x\nAnd y\nThen z',
    ])
  })

  test('a step the binder leaves out, or an unknown result, is a binder error', () => {
    const steps = [1, 2, 3].map((i) => ({ id: `01.${i}`, ticket: 'r/01', text: 'x' }))
    expect(parseVerdicts('[{"id":"01.1","result":"pass"},{"id":"01.2","result":"maybe"}]', steps)).toEqual([
      { id: '01.1', result: 'pass', detail: '' },
      { id: '01.2', result: 'binder-error', detail: '' },
      { id: '01.3', result: 'binder-error', detail: 'the binder gave no verdict for this step' },
    ])
    expect(parseVerdicts('all good', steps)).toBe('the binder did not answer with a JSON array')
  })

  test('a follow-up ticket names no file and carries the step word for word', () => {
    const text = followUpText({
      steps: [{ id: '01.2', ticket: 'r/01', text: 'Scenario: kept\nGiven a\nThen b' }],
      cites: ['kid'],
      checks: ['make test'],
      touches: ['item store', 'list view'],
    })
    expect(text).toContain('cites: kid')
    // #build-parallel: the follow-up touches what the followed ticket touched.
    expect(text).toContain('touches: item store, list view')
    expect(text).toContain('Scenario: kept\nGiven a\nThen b')
    expect(text).not.toMatch(/^files:/m)
  })
})

describe('where the steps live, and how a step is named', () => {
  test('one steps file per ticket number, under the run, outside any worktree', () => {
    expect(heldoutDir('/repo', 'r1')).toBe('/repo/.werk/heldout/r1')
    expect(stepsFile('/repo', 'r1', 'r1/03')).toBe('/repo/.werk/heldout/r1/03.steps.md')
  })

  test('the source versions sit beside the steps; a changed or gone card, or no record, makes them stale (#val-heldout-fresh)', () => {
    expect(sourcesFile('/p', 'r1', 'r1/03')).toBe('/p/.werk/heldout/r1/03.sources.json')
    expect(changedSources({ a: '1', b: '2', c: '3' }, { a: '1', b: '9', d: '4' })).toEqual(['b', 'c'])
    expect(changedSources({ a: '1' }, { a: '1', d: '4' })).toEqual([])
    expect(changedSources(undefined, { a: '1' })).toEqual(['the steps record no source cards'])
  })

  test('a step is named by its id and its scenario line', () => {
    expect(stepName({ id: '01.2', ticket: 'r1/01', text: 'Scenario: an item is kept\nGiven a\nThen b' })).toBe('01.2 an item is kept')
    expect(stepName({ id: '01.3', ticket: 'r1/01', text: 'Given a\nThen b' })).toBe('01.3 Given a')
  })
})

describe('the prompts', () => {
  const ticket: ParsedTicket = {
    file: '01.md',
    num: 1,
    title: 'List',
    cites: ['kid'],
    blockedBy: [],
    stories: [1],
    touches: ['list'],
    whatToBuild: 'List, end to end.',
    acceptance: ['It works'],
    checks: [],
    namesFiles: false,
  }

  test('the step author gets the brief, no code, and the scenario rules', () => {
    const p = authorPrompt({
      ticket,
      stories: ['1. As a user, I want to see the list.'],
      cards: [{ id: 'kid', kind: 'card', title: 'Kid', body: 'Kid body.' }],
    })
    expect(p).toContain('You are the step author')
    expect(p).toContain('You may not ask a question')
    expect(p).toContain('## The ticket: List')
    expect(p).toContain('List, end to end.')
    expect(p).toContain('- It works')
    expect(p).toContain('1. As a user, I want to see the list.')
    expect(p).toContain('Kid body.')
    expect(authorPrompt({ ticket, stories: [], cards: [] })).toContain('### User stories it delivers\n\n(none)')
  })

  test('the step author rewrites its earlier steps from the current cards, and may drop them all (#val-heldout-fresh)', () => {
    const steps = ['Scenario: a drag stops it\nGiven a build\nWhen the person drags it back\nThen the build stops']
    const p = rewritePrompt({
      ticket,
      stories: [],
      cards: [{ id: 'kid', kind: 'card', title: 'Kid', body: 'Only archive stops a build.' }],
      steps,
      changed: ['kid', 'the steps record no source cards'],
    })
    expect(p).toContain('You are the step author')
    expect(p).toContain('Only archive stops a build.')
    expect(p).toContain('these cards changed or went: #kid, the steps record no source cards')
    expect(p).toContain('Do not add a new scenario')
    expect(p).toContain(`answer with only ${NO_STEPS}`)
    expect(p.endsWith(steps[0])).toBe(true)
  })

  test('the binder gets every step by id, and the directory its tests must stay in', () => {
    const p = binderPrompt([
      { id: '01.1', ticket: 'r1/01', text: 'Scenario: one\nGiven a\nThen b' },
      { id: '02.1', ticket: 'r1/02', text: 'Scenario: two\nGiven c\nThen d' },
    ])
    expect(p).toContain('You are the binder')
    expect(p).toContain(`under \`${BOUND_DIR}/\``)
    expect(p).toContain('### 01.1\n\nTicket: r1/01\n\nScenario: one\nGiven a\nThen b\n\n### 02.1\n\nTicket: r1/02\n\nScenario: two')
  })

  test("the binder keeps its scratch projects apart and starts only the checkout's own command line", () => {
    const p = binderPrompt([{ id: '01.1', ticket: 'r1/01', text: 'Scenario: one\nGiven a\nThen b' }])
    expect(p).toContain('`mktemp -d`')
    expect(p).toContain('Never use a fixed name in `/tmp`')
    expect(p).toContain('a `werk` found on `PATH`')
  })

  test('the binder makes every scratch project a git repository', () => {
    const p = binderPrompt([{ id: '01.1', ticket: 'r1/01', text: 'Scenario: one\nGiven a\nThen b' }])
    expect(p).toContain('every scratch project runs `git init` before the first command')
    expect(p).toContain('never expect the product to accept a folder without one')
  })
})

describe('a step the judge found wrong (#val-heldout-own-leaves)', () => {
  test('goes back to the step author with the card and its words, and nothing of the test', () => {
    const p = judgedRewritePrompt({
      ticket: {
        file: '01.md',
        num: 1,
        title: 'List',
        cites: [],
        blockedBy: [],
        stories: [],
        touches: [],
        whatToBuild: 'w',
        acceptance: [],
        checks: [],
        namesFiles: false,
      },
      stories: [],
      cards: [],
      step: 'Scenario: the home shows',
      card: 'tabs',
      quote: 'The Map tab opens the last card',
      why: 'The step wants the home.',
    })
    expect(p).toStartWith(authorPrompt({ ticket: { title: 'List', whatToBuild: 'w', acceptance: [] } as never, stories: [], cards: [] }))
    expect(p).toContain('#tabs rules it out, in these words: "The Map tab opens the last card". The step wants the home.')
    expect(p).toContain('Scenario: the home shows')
    expect(p).toContain('NO STEPS')
  })
})

describe('the steps of a follow-up (#build-followup-file)', () => {
  const steps = ['aaaa', 'bb', 'cc', 'dddddddddd', 'e'].map((text, i) => ({ id: `01.${i + 1}`, ticket: 'r/01', text }))
  const textOf = (chunk: { text: string }[]) => chunk.map((s) => s.text).join('')

  test('fill one ticket after another in order, and a step too long to share goes alone', () => {
    expect(splitSteps(steps, textOf, 6).map(textOf)).toEqual(['aaaabb', 'cc', 'dddddddddd', 'e'])
    expect(splitSteps(steps, textOf, 100)).toEqual([steps])
    expect(splitSteps([], textOf, 6)).toEqual([])
  })
})

describe('parseVerdicts, more', () => {
  test('an entry with no id is skipped, and a fail keeps its detail', () => {
    const steps = [{ id: '01.1', ticket: 'r/01', text: 'x' }]
    expect(parseVerdicts('```json\n[{"result":"pass"},{"id":"01.1","result":"fail","detail":"gone"}]\n```', steps)).toEqual([
      { id: '01.1', result: 'fail', detail: 'gone' },
    ])
  })
})

describe('followUpText, more', () => {
  test('two failed steps are counted in the title, each with its own criterion and the checks', () => {
    const text = followUpText({
      steps: [
        { id: '01.1', ticket: 'r/01', text: 'Scenario: one\nGiven a\nThen b' },
        { id: '01.2', ticket: 'r/01', text: 'Scenario: two\nGiven c\nThen d' },
      ],
      cites: ['kid', 'base'],
      checks: ['make test', 'make lint'],
    })
    expect(text.split('\n')[0]).toBe('title: Make 2 failed user paths work')
    expect(text).toContain('cites: kid, base')
    expect(text).toContain('- [ ] A user can follow "one" from start to end, or both facts')
    expect(text).toContain('- [ ] A user can follow "two" from start to end, or both facts')
    expect(text).toContain('- `make test`\n- `make lint`')
  })
})

describe('changedPaths (#val-heldout-binder)', () => {
  test('reads raw paths, so a name git would quote keeps its directory prefix', () => {
    const z = '?? .werk-heldout/test-results/69-72-a person ✓/trace.zip\0 M src/app.ts\0R  new.ts\0old.ts\0'
    expect(changedPaths(z)).toEqual(['.werk-heldout/test-results/69-72-a person ✓/trace.zip', 'src/app.ts', 'new.ts'])
    expect(changedPaths('')).toEqual([])
  })
})

describe('a step through a capability that no merged ticket built (#val-heldout-unbuilt)', () => {
  const steps = [
    { id: '01.1', ticket: 'r1/01', text: 'Scenario: one\nGiven a\nThen b' },
    { id: '01.2', ticket: 'r1/01', text: 'Scenario: two\nGiven c\nThen d' },
  ]

  test('the binder is told the tickets that are not merged, and may answer unbuilt only then', () => {
    expect(binderPrompt(steps)).not.toContain('unbuilt')
    const p = binderPrompt(steps, [{ id: 'r1/02', title: 'Samples run' }])
    expect(p).toContain('answer "unbuilt" and put the ticket\'s id in "owner"')
    expect(p).toContain('- r1/02: Samples run')
    expect(p).toContain('| "unbuilt"')
  })

  test('an unbuilt step keeps its owner when an unmerged ticket other than its own builds the capability', () => {
    const answer = '[{"id":"01.1","result":"unbuilt","owner":"r1/02","detail":"no sample operation"},{"id":"01.2","result":"pass"}]'
    expect(parseVerdicts(answer, steps, ['r1/02'])).toEqual([
      { id: '01.1', result: 'unbuilt', detail: 'no sample operation', owner: 'r1/02' },
      { id: '01.2', result: 'pass', detail: '' },
    ])
  })

  test("a capability the step's own ticket forgot, or that no unmerged ticket owns, is a red step", () => {
    const own =
      '[{"id":"01.1","result":"unbuilt","owner":"r1/01","detail":"x"},{"id":"01.2","result":"unbuilt","owner":"r1/09","detail":"y"}]'
    expect(parseVerdicts(own, steps, ['r1/01', 'r1/02'])).toMatchObject([{ result: 'fail' }, { result: 'fail' }])
    expect(parseVerdicts('[{"id":"01.1","result":"unbuilt","detail":"x"}]', steps, ['r1/02'])).toMatchObject([
      { result: 'fail' },
      { result: 'binder-error' },
    ])
  })

  test('a follow-up tells its builder to close with no change when both facts hold (#val-heldout-unbuilt)', () => {
    const text = followUpText({ steps: [steps[0]], cites: ['kid'], checks: ['make test'] })
    expect(text).toContain('When both facts hold for every path, change no code')
    expect(text).toContain('or both facts above hold for it and a passing unit test at its seam states its outcome')
  })
})

describe('a red step that contradicts its card (#st-heldout-step-contradiction)', () => {
  const ticket = { title: 'T', whatToBuild: 'Build it.', acceptance: ['it works'] } as ParsedTicket
  const red = [{ id: '01.1', ticket: 'r1/01', text: 'Scenario: pos\nGiven a\nThen position 3', detail: 'got 2' }]

  test('the step author reads each red step with what the binder saw', () => {
    const p = contradictionPrompt({ ticket, stories: [], cards: [], red })
    expect(p).toContain('You are the step author')
    expect(p).toContain('### 01.1\n\nScenario: pos\nGiven a\nThen position 3\n\nWhat the binder saw: got 2')
    expect(p).toContain('"verdict": "agrees" | "contradicts"')
  })

  test('only a step marked contradicts counts; an unreadable answer or an unknown id agrees', () => {
    const answer =
      '```json\n[{"id":"01.1","verdict":"contradicts","card":"#e-card","why":"it says 2"},{"id":"09.9","verdict":"contradicts","card":"x"},{"id":"01.2","verdict":"agrees"}]\n```'
    expect([...parseContradictions(answer, ['01.1', '01.2'])]).toEqual([['01.1', { card: 'e-card', why: 'it says 2' }]])
    expect(parseContradictions('no idea', ['01.1']).size).toBe(0)
    expect(parseContradictions('[{"id":"01.1","verdict":"contradicts"}]', ['01.1']).get('01.1')).toEqual({ card: '', why: '' })
  })

  test('the decision follow-up asks for a decision pass first and cites the contradicted cards', () => {
    const text = decisionStepText({
      of: 'r1/01',
      steps: [{ step: { id: '01.1', ticket: 'r1/01', text: red[0].text }, card: 'e-card', why: 'it says 2' }],
      cites: ['kid'],
      checks: ['make test'],
      touches: ['excerpt'],
    })
    expect(text.split('\n')[0]).toBe('title: Judge a held-out step against a decided card')
    expect(text).toContain('cites: kid, e-card')
    expect(text).toContain('touches: excerpt')
    expect(firstDecision(text.split('## What to build')[1])).toContain('a held-out step of r1/01 contradicts a decided card')
    expect(text).toContain('It contradicts #e-card: it says 2')
    expect(firstDecision('Build it.')).toBeUndefined()
  })

  test('the hold file sits beside the steps file', () => {
    expect(holdFile('/p', 'r1', 'r1/03')).toBe('/p/.werk/heldout/r1/03.held.json')
  })
})

describe('bound tests are kept per step text (#val-heldout-bind-new)', () => {
  const s1 = { id: '01.1', ticket: 'r/01', text: 'Scenario: a\nGiven x\nThen y' }
  const s2 = { id: '01.2', ticket: 'r/01', text: 'Scenario: b\nGiven x\nThen z' }

  test('a step is bound only while its text is the one its test was written for', () => {
    const kept = { '01.1': { print: stepPrint(s1), run: 'sh a.sh' }, '01.2': { print: 'old text', run: 'sh b.sh' } }
    expect(splitBound([s1, s2], kept)).toEqual({ bound: [s1], fresh: [s2] })
  })

  test('only a passed or failed step with a command is recorded; any other binder step loses its entry', () => {
    const kept = { '01.2': { print: 'old', run: 'sh old.sh' } }
    const next = keptAfter(
      kept,
      [s1, s2],
      [
        { id: '01.1', result: 'fail', detail: '' },
        { id: '01.2', result: 'binder-error', detail: '' },
      ],
      { '01.1': 'sh a.sh', '01.2': 'sh b.sh' },
    )
    expect(next).toEqual({ '01.1': { print: stepPrint(s1), run: 'sh a.sh' } })
    expect(keptAfter({}, [s1], [{ id: '01.1', result: 'pass', detail: '' }], {})).toEqual({})
  })

  test('an unreadable record or command file records nothing', () => {
    expect(parseKept('not json')).toEqual({})
    expect(parseKept('{"a":{"print":"p","run":" "},"b":{"print":"p","run":"x"}}')).toEqual({ b: { print: 'p', run: 'x' } })
    expect(parseCommands(undefined)).toEqual({})
    expect(parseCommands('{"a":"sh a.sh","b":3,"c":""}')).toEqual({ a: 'sh a.sh' })
  })
})

describe('a red kept test is bound once more (#val-heldout-rebind-red)', () => {
  const s1 = { id: '01.1', ticket: 'r/01', text: 'Scenario: a\nGiven x\nThen y' }
  const s2 = { id: '01.2', ticket: 'r/01', text: 'Scenario: b\nGiven x\nThen z' }
  const old = { '01.1': { print: stepPrint(s1), run: 'sh old1.sh' }, '01.2': { print: stepPrint(s2), run: 'sh old2.sh' } }

  test('only a new test that passed, with a command, takes the place of the old one', () => {
    const next = keptAfterRebind(
      old,
      [s1, s2],
      [
        { id: '01.1', result: 'pass', detail: '' },
        { id: '01.2', result: 'fail', detail: '' },
      ],
      { '01.1': 'sh new1.sh', '01.2': 'sh new2.sh' },
    )
    expect(next).toEqual({ '01.1': { print: stepPrint(s1), run: 'sh new1.sh' }, '01.2': { print: stepPrint(s2), run: 'sh old2.sh' } })
  })

  test('a second binding that could not run, or left no command, keeps the old test', () => {
    const next = keptAfterRebind(
      old,
      [s1, s2],
      [
        { id: '01.1', result: 'binder-error', detail: '' },
        { id: '01.2', result: 'pass', detail: '' },
      ],
      { '01.1': 'sh new1.sh' },
    )
    expect(next).toEqual(old)
  })

  test('the test files of a command are the paths under the binder folder it names', () => {
    expect(testFiles(`sh ${BOUND_DIR}/t03_1.sh && bun ${BOUND_DIR}/drive.ts "${BOUND_DIR}/b c" ${BOUND_DIR}/t03_1.sh`)).toEqual([
      `${BOUND_DIR}/t03_1.sh`,
      `${BOUND_DIR}/drive.ts`,
      `${BOUND_DIR}/b`,
    ])
    expect(testFiles('make test')).toEqual([])
  })

  test('each final run has its own list of rebound steps, and every other run shares the plan list', () => {
    expect(reboundFile('final-1797760394790')).toBe('rebound-final-1797760394790.json')
    expect(reboundFile('final-1797760394790')).not.toBe(reboundFile('final-1797760999999'))
    expect(reboundFile('own-01-1')).toBe(REBOUND_FILE)
    expect(reboundFile('after-02')).toBe(REBOUND_FILE)
  })

  test('the binder prompt asks for tests that select by name and commands that build what they read', () => {
    const p = binderPrompt([{ id: '01.1', ticket: 'r1/01', text: 'Scenario: a\nGiven b\nThen c' }])
    expect(p).toContain('never by its place among others')
    expect(p).toContain('build whatever its test reads')
  })

  test('an unreadable list of rebound steps lists none', () => {
    expect(parseRebound(undefined)).toEqual([])
    expect(parseRebound('not json')).toEqual([])
    expect(parseRebound('{"a":1}')).toEqual([])
    expect(parseRebound('["01.1", 3]')).toEqual(['01.1'])
  })
})

describe('the diagnosis of a capped step follow-up (#st-followup-diagnose)', () => {
  const ticket = { title: 'T', whatToBuild: 'Build it.', acceptance: ['it works'] } as ParsedTicket
  const red = [{ id: '01.1', ticket: 'r1/01', text: 'Scenario: pos\nGiven a\nThen position 3', detail: 'got 2' }]

  test('the prompt gives each red step with what the binder saw and its bound command, and says why the ticket stopped', () => {
    const p = diagnosisPrompt({
      ticket,
      stories: [],
      cards: [],
      red,
      stopped: 'it used its cap of 5 passes',
      commands: { '01.1': 'bun test a.test.ts' },
    })
    expect(p).toContain('it used its cap of 5 passes')
    expect(p).toContain('What the binder saw: got 2\nThe command of its bound test: bun test a.test.ts')
    expect(p).toContain('"cause": "code" | "step" | "test" | "setup"')
  })

  test('a cause counts for a known step; an unknown cause, an unknown id or an unreadable answer names nothing', () => {
    const answer = '[{"id":"01.1","cause":"setup","why":"no data"},{"id":"01.2","cause":"magic"},{"id":"09.9","cause":"test"}]'
    expect([...parseDiagnosis(answer, ['01.1', '01.2'])]).toEqual([['01.1', { cause: 'setup', why: 'no data' }]])
    expect(parseDiagnosis('no idea', ['01.1']).size).toBe(0)
  })
})

describe('the setup script of the binder (#val-heldout-binder-base)', () => {
  test('the binder is told to keep one setup script and to copy its base project in every test', () => {
    const p = binderPrompt([{ id: '01.1', ticket: 'r1/01', text: 'Scenario: a\nGiven b\nThen c' }])
    expect(p).toContain(`${BOUND_DIR}/setup.sh`)
    expect(p).toContain('$WERK_BASE')
    expect(p).toContain('it never changes the base')
  })
})

describe('a step that is red again with the same output (#val-heldout-repeat-red)', () => {
  test('two failure outputs that differ only in digits and spacing have the same print', () => {
    expect(redPrint('FAIL: port 4001 took 812ms')).toBe(redPrint('FAIL:  port 4977\ntook 9ms '))
    expect(redPrint('FAIL: port 4001')).not.toBe(redPrint('FAIL: the file is missing'))
  })

  test('a step is red again only when the print of its last filing matches', () => {
    const reds = { '01.2': { print: redPrint('gone after 3 restarts') } }
    expect(redAgain(reds, '01.2', 'gone after 5 restarts')).toBe(true)
    expect(redAgain(reds, '01.2', 'another failure')).toBe(false)
    expect(redAgain(reds, '01.3', 'gone after 5 restarts')).toBe(false)
  })

  test('an unreadable record, or an entry with no print, remembers nothing', () => {
    expect(parseReds('not json')).toEqual({})
    expect(parseReds(undefined)).toEqual({})
    expect(
      parseReds(JSON.stringify({ a: { print: 'x', reviewed: true }, b: { reviewed: true }, c: { print: 'y', reviewed: 'yes' } })),
    ).toEqual({ a: { print: 'x', reviewed: true }, c: { print: 'y' } })
  })

  test('the review prompt gives every earlier scenario, the red ones with what the binder saw, and names the faults to look for', () => {
    const ticket = { title: 'T', whatToBuild: 'w', acceptance: ['a'], cites: [], blockedBy: [], stories: [] } as unknown as ParsedTicket
    const prompt = reviewPrompt({
      ticket,
      stories: [],
      cards: [],
      steps: ['Scenario: one\nGiven a\nThen b', 'Scenario: two\nGiven c\nThen d'],
      red: [{ id: '01.2', ticket: 'r/01', text: 'Scenario: two\nGiven c\nThen d', detail: 'the server is running' }],
    })
    expect(prompt).toContain('Scenario: one\nGiven a\nThen b')
    expect(prompt).toContain('### 01.2\n\nWhat the binder saw: the server is running')
    expect(prompt).toContain('not built yet')
    expect(prompt).toContain(NO_STEPS)
  })

  test('the step author is told never to state that a capability is missing or not built yet', () => {
    const ticket = { title: 'T', whatToBuild: 'w', acceptance: ['a'], cites: [], blockedBy: [], stories: [] } as unknown as ParsedTicket
    expect(authorPrompt({ ticket, stories: [], cards: [] })).toContain('never states that a capability is missing or not built yet')
  })

  test('the step author enters each new entry point directly and at a near miss, within the scenario count (#val-heldout-side-entry)', () => {
    const ticket = { title: 'T', whatToBuild: 'w', acceptance: ['a'], cites: [], blockedBy: [], stories: [] } as unknown as ParsedTicket
    const p = authorPrompt({ ticket, stories: [], cards: [] })
    expect(p).toContain('reaches it directly, not through a link inside the product')
    expect(p).toContain('a near miss the product does not have')
    expect(p).toContain('the entry-point scenarios included')
  })
})

describe("countRed: red passes in a row of a ticket's own steps (#val-heldout-own, #val-heldout-own-rerun)", () => {
  const v = (result: 'pass' | 'fail' | 'binder-error', flaky?: boolean) => [
    { id: '01.2', result, detail: 'x', ...(flaky ? { flaky } : {}) },
  ]
  /** Runs the passes in order and returns, per pass, whether the step went back to the builder or left the gate. */
  const passes = (...ps: ReturnType<typeof v>[]) => {
    let before = new Set<string>()
    return ps.map((p) => {
      const c = countRed(before, p)
      before = c.redNow
      return c.repeated.length ? 'repeated' : c.red.length ? 'red' : '-'
    })
  }

  test('red, red: the second red leaves the gate', () => {
    expect(passes(v('fail'), v('fail'))).toEqual(['red', 'repeated'])
  })

  test('red, green, red: a green pass ends the count', () => {
    expect(passes(v('fail'), v('pass'), v('fail'))).toEqual(['red', '-', 'red'])
  })

  test('red, not run, red: a not-run pass ends the count', () => {
    expect(passes(v('fail'), v('binder-error'), v('fail'))).toEqual(['red', '-', 'red'])
  })

  test('red, flaky, red: a flaky pass is skipped, so the step leaves the gate', () => {
    expect(passes(v('fail'), v('pass', true), v('fail'))).toEqual(['red', '-', 'repeated'])
  })

  test('flaky, red: a flaky pass does not add to the count', () => {
    expect(passes(v('pass', true), v('fail'))).toEqual(['-', 'red'])
  })

  test('the set it is given is not changed', () => {
    const before = new Set(['01.2'])
    countRed(before, v('pass'))
    expect([...before]).toEqual(['01.2'])
  })
})

describe('test writer groups of the final run (#val-heldout-final-writers)', () => {
  const step = (ticket: string, k: number) => ({ id: `${ticket}.${k}`, ticket: `r1/${ticket}`, text: `Scenario: ${ticket}.${k}` })

  test('a group holds the steps of a fixed number of tickets, in order, and a ticket is never split', () => {
    const steps = [step('01', 1), step('01', 2), step('02', 1), step('03', 1), step('03', 2)]
    expect(writerGroups(steps, 2).map((g) => g.map((s) => s.id))).toEqual([
      ['01.1', '01.2', '02.1'],
      ['03.1', '03.2'],
    ])
    expect(writerGroups(steps).map((g) => g.length)).toEqual([5])
    expect(writerGroups([], 2)).toEqual([])
  })

  test('a file written by an earlier group with other content is a clash; the same content is not', () => {
    const earlier = new Map([
      ['setup.sh', 'a'],
      ['helper.sh', 'h'],
    ])
    const wrote = new Map([
      ['setup.sh', 'b'],
      ['helper.sh', 'h'],
      ['02.1.sh', 'x'],
    ])
    expect(writerClashes(earlier, wrote)).toEqual(['setup.sh'])
  })
})
