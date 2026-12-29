// I/O module: the two verbs that write a run's decisions, at the command line. Their tests are
// named behaviours, not a coverage number (#how-test-coverage covers pure files only).
import { describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { foldBoard } from '../board.ts'
import { CLI, makeRepo, planTicket, readJsonl, writeLog } from '../testing/fixture.ts'
import { ticket } from '../testing/samples.ts'

function project() {
  const repo = makeRepo()
  writeLog(repo, [
    { id: 'root', body: 'The root decision.' },
    { id: 'kid', parent: 'root', title: 'Kid' },
    { id: 'store', parent: 'root', title: 'Every project keeps its data locally' },
  ])
  const id = planTicket(repo, { text: ticket({ title: 'First', cites: 'kid', stories: '1' }) })
  const logPath = join(repo, '.werk', 'log.jsonl')
  const boardPath = join(repo, '.werk', 'board.jsonl')
  const werk = (args: string[]) =>
    spawnSync(process.execPath, [CLI, ...args], {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, WERK_LOG: logPath, WERK_BOARD: boardPath },
    })
  const tickets = () => [...foldBoard(readJsonl(boardPath)).tickets.values()]
  /** A decision of the builder of the one ticket, with `title` as its choice. */
  const decide = (title: string) => {
    const r = werk([
      'decide',
      id,
      '--question',
      'Where?',
      '--title',
      title,
      '--rule',
      `${title}.`,
      '--why',
      'Smallest.',
      '--review',
      'It grows.',
      '--chosen',
      title,
      '--unchallenged',
      'No other answer came up.',
      '--card',
      'kid',
    ])
    expect(r.status).toBe(0)
  }
  const recorded = (): Array<{ card?: string; amend?: boolean; noCard?: string }> =>
    tickets()[0]!.decisions.map(({ card, amend, noCard }) => ({ card, amend, noCard }))
  return { repo, id, werk, tickets, decide, recorded }
}

describe('werk decide (#build-agent-decisions, #build-decision-card)', () => {
  test('refuses a decision with no review condition, and writes nothing', () => {
    const p = project()
    const r = p.werk([
      'decide',
      p.id,
      '--question',
      'Where?',
      '--title',
      'One file.',
      '--rule',
      'One file.',
      '--why',
      'Smallest.',
      '--chosen',
      'One file',
      '--option',
      'One file — simplest',
      '--card',
      'kid',
    ])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('--review is required')
    expect(p.tickets()[0]!.decisions).toEqual([])
  })

  test('marks the chosen option by its place, even when --chosen carries its reason', () => {
    const p = project()
    const r = p.werk([
      'decide',
      p.id,
      '--question',
      'Which folders?',
      '--title',
      'Server code lives in server/ and client code in client/.',
      '--rule',
      'Server code lives in server/ and client code in client/.',
      '--why',
      'One folder per runtime.',
      '--review',
      'A third runtime needs a folder of its own.',
      '--chosen',
      'server/ and client/ — plain names, one folder per runtime',
      '--option',
      'src/ and web/ — the names werk uses',
      '--option',
      'server/ and client/ — plain names',
      '--card',
      'kid',
    ])
    expect(r.status).toBe(0)
    const d = p.tickets()[0]!.decisions[0]!
    expect(d).toMatchObject({ chosen: 'server/ and client/', chosenIndex: 1, review: 'A third runtime needs a folder of its own.' })
    expect(d.options.map((o) => o.label)).toEqual(['src/ and web/', 'server/ and client/'])
  })

  test('refuses a decision with no short title, or a title that holds the details of the rule, and writes nothing', () => {
    const p = project()
    const base = [
      'decide',
      p.id,
      '--question',
      'Where?',
      '--rule',
      'One file.',
      '--why',
      'Smallest.',
      '--review',
      'It grows.',
      '--chosen',
      'One file',
      '--unchallenged',
      'No other answer came up.',
      '--card',
      'kid',
    ]
    expect(p.werk(base).stderr).toContain('--title is required')
    const long = p.werk([
      ...base,
      '--title',
      'The list lives in one file per project, written as JSON, read at start and written on every change',
    ])
    expect(long.status).toBe(1)
    expect(long.stderr).toContain('--title has 19 words; give the choice in at most 15')
    expect(p.tickets()[0]!.decisions).toEqual([])
  })
})

describe('werk decide: a decision with one option, and the basis lines (#build-decision-card)', () => {
  test('a decision with only its chosen option is refused without the statement that no other was weighed, and the refusal prints the fix (#build-decision-card-builder-decision-only-one)', () => {
    const p = project()
    const call = [
      'decide',
      p.id,
      '--question',
      'Ask before a removal?',
      '--title',
      'A removal asks for no confirmation.',
      '--rule',
      'A removal asks for no confirmation.',
      '--why',
      'It can be undone.',
      '--review',
      'A person loses work to a removal.',
      '--chosen',
      'No confirmation',
      '--card',
      'kid',
    ]
    const refused = p.werk(call)
    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain(`werk decide ${p.id} --question "Ask before a removal?"`)
    expect(refused.stderr).toContain('--card kid --unchallenged "<why no other option was weighed>"')
    expect(p.tickets()[0]!.decisions).toEqual([])
    expect(p.werk([...call, '--unchallenged', 'No other answer came up: an undo exists.']).status).toBe(0)
    expect(p.tickets()[0]!.decisions[0]!.unchallenged).toBe('No other answer came up: an undo exists.')
  })

  test('a decision with several options and the statement that no other was weighed is refused (#build-decision-card-builder-decision-only-one)', () => {
    const p = project()
    const call = [
      'decide',
      p.id,
      '--question',
      'Ask before a removal?',
      '--title',
      'A removal asks for no confirmation.',
      '--rule',
      'A removal asks for no confirmation.',
      '--why',
      'It can be undone.',
      '--review',
      'A person loses work to a removal.',
      '--option',
      'Confirm — safer',
      '--chosen',
      'No confirmation',
      '--card',
      'kid',
    ]
    const refused = p.werk([...call, '--unchallenged', 'No other answer came up.'])
    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('--unchallenged says no other option was weighed, but the call gives 2 options')
    expect(p.tickets()[0]!.decisions).toEqual([])
    expect(p.werk(call).status).toBe(0)
  })

  test('werk decide refuses a --basis line for a card no --card cites, or with no reason, and writes nothing', () => {
    const p = project()
    const base = [
      'decide',
      p.id,
      '--question',
      'Where?',
      '--title',
      'One file.',
      '--rule',
      'One file.',
      '--why',
      'Smallest.',
      '--review',
      'It grows.',
      '--chosen',
      'One file',
      '--unchallenged',
      'No other answer came up.',
      '--card',
      'kid',
    ]
    const stray = p.werk([...base, '--basis', 'store — local data'])
    expect(stray.status).toBe(1)
    expect(stray.stderr).toContain('--basis names "store", which no --card cites')
    const bare = p.werk([...base, '--card', 'store', '--basis', 'store'])
    expect(bare.status).toBe(1)
    expect(bare.stderr).toContain('needs a reason')
    expect(p.tickets()[0]!.decisions).toEqual([])
  })
})

describe('werk card-decision (#build-run-review)', () => {
  test('records several decisions in one proposed card, and a later record replaces an earlier one', () => {
    const p = project()
    p.decide('One file')
    p.decide('One folder')
    expect(p.werk(['add', 'storage', '--who', 'you', '--title', 'The data stays in one place', '--parent', 'kid']).status).toBe(0)
    const r = p.werk(['card-decision', `${p.id}:d1`, `${p.id}:d2`, '--card', '#storage'])
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('in the proposed card storage')
    expect(p.recorded()).toEqual([{ card: 'storage' }, { card: 'storage' }])
    expect(p.werk(['card-decision', `${p.id}:d2`, '--no-card', 'A fact of the code.']).status).toBe(0)
    expect(p.recorded()).toEqual([{ card: 'storage' }, { noCard: 'A fact of the code.' }])
  })

  test('a card of the map holds a decision only with a proposed change, and the record says it is an amend', () => {
    const p = project()
    p.decide('One file')
    const refused = p.werk(['card-decision', `${p.id}:d1`, '--card', 'store'])
    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('"store" has no proposal that waits for a person')
    expect(p.werk(['propose', 'store', '--why', 'The data stays in one file on the machine.']).status).toBe(0)
    expect(p.werk(['card-decision', `${p.id}:d1`, '--card', 'store']).status).toBe(0)
    expect(p.recorded()).toEqual([{ card: 'store', amend: true }])
  })

  test('a wrong decision, a card that is not in the map, and a call with both or neither record nothing', () => {
    const p = project()
    p.decide('One file')
    const d1 = `${p.id}:d1`
    for (const [args, says] of [
      [[d1, `${p.id}:d9`, '--no-card', 'x'], `no decision "${p.id}:d9"`],
      [[d1, '--card', 'nothing'], '"nothing" is not a card in the map'],
      [[d1], 'card-decision <ticket>:<dN>'],
      [[d1, '--card', 'kid', '--no-card', 'x'], 'card-decision <ticket>:<dN>'],
      [[d1, '--no-card'], '--no-card needs a value'],
      [['--open', 'no-such-run'], 'no tickets of run "no-such-run"'],
    ] as const) {
      const r = p.werk(['card-decision', ...args])
      expect(r.status).toBe(1)
      expect(r.stderr).toContain(says)
    }
    expect(p.recorded()).toEqual([{}])
  })

  test('--open lists the decisions with no record, and one whose card is not in the map', () => {
    const p = project()
    p.decide('One file')
    p.decide('One folder')
    const run = p.tickets()[0]!.run
    expect(p.werk(['add', 'storage', '--who', 'you', '--title', 'The data stays in one place', '--parent', 'kid']).status).toBe(0)
    expect(p.werk(['card-decision', `${p.id}:d1`, '--card', 'storage']).status).toBe(0)
    const one = p.werk(['card-decision', '--open', run])
    expect(one.stdout).toContain(`${p.id}:d2: One folder.`)
    expect(one.stdout).not.toContain(`${p.id}:d1`)
    expect(p.werk(['discard', 'storage']).status).toBe(0)
    expect(p.werk(['card-decision', '--open', run]).stdout).toContain(`${p.id}:d1 (its card #storage is not in the map)`)
    expect(p.werk(['card-decision', `${p.id}:d1`, `${p.id}:d2`, '--no-card', 'A fact of the code.']).status).toBe(0)
    expect(p.werk(['card-decision', '--open', run]).stdout).toContain('has a card or a reason')
  })
})
