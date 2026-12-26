// I/O module: cardDecisions drives the command line against a real log. Its tests are named
// behaviours, not a coverage number (#how-test-coverage covers pure files only).
import { describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { foldBoard } from './board.ts'
import { cardDecisions } from './decision-cards.ts'
import { fold } from './fold.ts'
import { CLI, makeRepo, planTicket, readJsonl, writeLog } from './testing/fixture.ts'
import { ticket } from './testing/samples.ts'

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
  const card = () => cardDecisions(repo, { logPath, boardPath, tickets: tickets() })
  const graph = () => fold(readJsonl(logPath))
  /** An older board record, written as `werk decide` wrote it before the index and the review. */
  const oldRecord = (payload: Record<string, unknown>) => {
    const seq = readJsonl(boardPath).length + 1
    appendFileSync(
      boardPath,
      `${JSON.stringify({ seq, at: '2026-10-31T10:00:00.000Z', actor: 'agent', type: 'ticket.decision', payload: { id, decision: 'd1', by: 'builder', source: 'builder', ...payload } })}\n`,
    )
  }
  return { repo, id, werk, tickets, card, graph, oldRecord }
}

const edgesOf = (g: ReturnType<typeof fold>, from: string) => [...g.edges, ...g.ghostEdges].filter((e) => e.from === from || e.to === from)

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
    expect(p.tickets()[0].decisions).toEqual([])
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
    const [d] = p.tickets()[0].decisions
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
    expect(p.tickets()[0].decisions).toEqual([])
  })
})

describe('a decision becomes a decided card when the run ends (#build-decision-card)', () => {
  test('the card arrives decided: the person decides, it refines its card, depends on the others, carries the review as its kill criterion and each option not chosen', () => {
    const p = project()
    expect(
      p.werk([
        'decide',
        p.id,
        '--question',
        'Where does the list live?',
        '--title',
        'One file holds the list',
        '--rule',
        'The list lives in one file per project.',
        '--why',
        'It is the smallest change.',
        '--review',
        'Two people edit one list at the same time.',
        '--chosen',
        'One file',
        '--option',
        'A database — more moving parts',
        '--option',
        'One file — nothing to install',
        '--card',
        'kid',
        '--card',
        'store',
      ]).status,
    ).toBe(0)
    expect(p.card()).toEqual(['kid-one-file-holds-list'])
    const g = p.graph()
    const c = g.nodes.get('kid-one-file-holds-list')!
    expect(c).toMatchObject({
      title: 'One file holds the list',
      why: 'It is the smallest change.',
      body: 'The list lives in one file per project.\n\nnothing to install',
      status: 'decided',
      who: 'you',
      proposed: true,
    })
    expect(c.kill).toEqual([expect.objectContaining({ form: 'manual', text: 'Two people edit one list at the same time.' })])
    const edges = edgesOf(g, 'kid-one-file-holds-list')
    expect(edges).toContainEqual(expect.objectContaining({ from: 'kid-one-file-holds-list', to: 'kid', type: 'refines' }))
    expect(edges).toContainEqual(
      expect.objectContaining({
        from: 'kid-one-file-holds-list',
        to: 'store',
        type: 'depends_on',
        why: expect.stringContaining('Every project keeps its data locally'),
      }),
    )
    expect(edges).not.toContainEqual(expect.objectContaining({ to: 'kid', type: 'depends_on' }))
    expect(edges.filter((e) => e.type === 'alternative_to').map((e) => e.from)).toEqual(['kid-one-file-holds-list:opt0'])
    expect(g.nodes.get('kid-one-file-holds-list:opt0')).toMatchObject({ kind: 'option', title: 'A database', why_not: 'more moving parts' })
    expect(c.noBasis).toBeFalsy()
    expect(c.noAlternative).toBeFalsy()
    expect(p.tickets()[0].decisions[0].card).toBe('kid-one-file-holds-list')
  })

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
    expect(p.tickets()[0].decisions).toEqual([])
    expect(p.werk([...call, '--unchallenged', 'No other answer came up: an undo exists.']).status).toBe(0)
    expect(p.tickets()[0].decisions[0].unchallenged).toBe('No other answer came up: an undo exists.')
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
    expect(p.tickets()[0].decisions).toEqual([])
    expect(p.werk(call).status).toBe(0)
  })

  test('an older record with one option and no statement gets none from the conversion, so no card is left (#build-decision-card-builder-decision-only-one)', () => {
    const p = project()
    p.oldRecord({
      question: 'Where?',
      rule: 'One file.',
      reason: 'Smallest.',
      review: 'It grows.',
      chosen: 'One file',
      options: [{ label: 'One file', why: '' }],
      cards: ['kid'],
    })
    expect(p.card()).toEqual([])
    expect([...p.graph().nodes.keys()].filter((k) => k.startsWith('kid-'))).toEqual([])
    expect(p.tickets()[0].decisions[0].card).toBeUndefined()
  })

  test('a decision that cites only its parent and weighed no other answer is decided on its two waivers', () => {
    const p = project()
    expect(
      p.werk([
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
        '--unchallenged',
        'No other answer came up.',
      ]).status,
    ).toBe(0)
    const [id] = p.card()
    const c = p.graph().nodes.get(id)!
    expect(c).toMatchObject({ status: 'decided', noBasis: true, noAlternative: true })
    // #build-decision-card-builder-decision-only-one: the builder's statement reaches the card (#map-contract).
    expect(c.noAlternativeWhy).toBe('No other answer came up.')
    expect(c.noBasisWhy).toBe('The decision cites no card besides the one it refines.')
    expect(edgesOf(p.graph(), id).filter((e) => e.type === 'depends_on' || e.type === 'alternative_to')).toEqual([])
  })

  test('an older record keeps the chosen answer out of the rejected options, though its words differ from the option label', () => {
    const p = project()
    p.oldRecord({
      question: 'Which folders?',
      rule: 'Server code lives in server/ and client code in client/.',
      reason: 'One folder per runtime.',
      chosen: 'server/ and client/ — plain names, one folder per runtime',
      options: [
        { label: 'server/ and client/ — plain names, one folder per runtime', why: '' },
        { label: 'server/ and client/', why: 'plain names, one folder per runtime' },
        { label: 'src/ and web/', why: 'the names werk uses' },
      ],
      cards: ['kid'],
    })
    const [id] = p.card()
    const g = p.graph()
    const options = edgesOf(g, id)
      .filter((e) => e.type === 'alternative_to')
      .map((e) => g.nodes.get(e.from)!.title)
    expect(options).toEqual(['src/ and web/'])
    expect(g.nodes.get(id)).toMatchObject({ status: 'decided', body: 'plain names, one folder per runtime' })
  })

  test('an older record with no review condition gets a revisit criterion and is still decided', () => {
    const p = project()
    p.oldRecord({
      question: 'Where?',
      rule: 'One file.',
      reason: 'Smallest.',
      chosen: 'One file',
      options: [
        { label: 'One file', why: '' },
        { label: 'A database', why: 'heavy' },
      ],
      cards: ['kid'],
    })
    const [id] = p.card()
    const c = p.graph().nodes.get(id)!
    expect(c.status).toBe('decided')
    expect(c.kill).toEqual([expect.objectContaining({ form: 'revisit' })])
  })

  test('each depends_on edge takes its reason from the --basis line of its card, and a card with none gets a plain reason', () => {
    const p = project()
    writeLog(p.repo, [
      { id: 'root', body: 'The root decision.' },
      { id: 'kid', parent: 'root', title: 'Kid' },
      { id: 'store', parent: 'root', title: 'Every project keeps its data locally' },
      { id: 'undo', parent: 'root', title: 'Every change can be undone' },
    ])
    expect(
      p.werk([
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
        '--card',
        'store',
        '--card',
        '#undo',
        '--basis',
        '#store — the list stays on the person’s machine',
      ]).status,
    ).toBe(0)
    expect(p.tickets()[0].decisions[0].basis).toEqual({ store: 'the list stays on the person’s machine' })
    const [id] = p.card()
    const deps = edgesOf(p.graph(), id).filter((e) => e.type === 'depends_on')
    expect(deps).toContainEqual(expect.objectContaining({ to: 'store', why: 'the list stays on the person’s machine' }))
    expect(deps).toContainEqual(
      expect.objectContaining({ to: 'undo', why: 'The choice rests on this card, which the decision cites: Every change can be undone.' }),
    )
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
    expect(p.tickets()[0].decisions).toEqual([])
  })

  test("an arbiter's ruling on a dispute stays on the board, while its answer to a grader's gap becomes a card (#build-dispute, #build-arbiter)", () => {
    const p = project()
    p.oldRecord({
      decision: 'd1',
      question: 'Is the finding right?',
      rule: 'Waive the finding',
      reason: 'The builder read the cards right.',
      review: 'The grader fails the card again.',
      chosen: 'Waive',
      chosenIndex: 1,
      options: [
        { label: 'Keep', why: 'the grader read the cards right' },
        { label: 'Waive', why: 'the builder read the cards right' },
      ],
      cards: ['kid'],
      by: 'arbiter',
      source: 'dispute',
      waives: ['kid'],
    })
    p.oldRecord({
      decision: 'd2',
      question: 'Sorted or not?',
      rule: 'The list is sorted by name.',
      reason: 'Readable.',
      review: 'People look for the newest item first.',
      chosen: 'Sorted',
      chosenIndex: 0,
      options: [
        { label: 'Sorted', why: '' },
        { label: 'Insertion order', why: 'hard to scan' },
      ],
      cards: ['kid'],
      by: 'arbiter',
      source: 'grader',
    })
    expect(p.card()).toEqual(['kid-list-sorted-name'])
    const [dispute, gap] = p.tickets()[0].decisions
    expect(dispute).toMatchObject({ source: 'dispute', waives: ['kid'] })
    expect(dispute.card).toBeUndefined()
    expect(gap.card).toBe('kid-list-sorted-name')
    expect([...p.graph().nodes.keys()].filter((k) => k.includes('waive'))).toEqual([])
  })

  test('a decision that already has its card is not proposed again', () => {
    const p = project()
    p.werk([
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
    ])
    expect(p.card()).toHaveLength(1)
    expect(p.card()).toEqual([])
  })
})
