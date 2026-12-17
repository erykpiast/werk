import { expect, test } from 'bun:test'
import { newNode, type PausedTrace, type StaleTrace } from '@werk/map'
import { formatBoard, formatCard, formatMarkList, formatMatches, formatRemoved, formatSubverbList, formatVerbList, formatWarnings } from './format.ts'

const card = newNode('what', { title: 'What shop does', status: 'decided' })

test('a card prints its id, title and status, and nothing for words it does not have', () => {
  expect(formatCard(card)).toBe('#what — What shop does\nstatus: decided\n')
})

test('a card with a parent, a why and a body prints each in turn', () => {
  expect(formatCard({ ...card, id: 'x', parent: 'what', why: 'Because.', body: 'The rule.' })).toBe(
    '#x — What shop does\nstatus: decided\nparent: #what\n\nBecause.\n\nThe rule.\n',
  )
})

test('a ghost prints as proposed, with who decides and each waiver', () => {
  expect(formatCard({ ...card, ghost: true, status: 'open', who: 'you', noBasis: 'top', unchallenged: 'none' })).toBe(
    '#what — What shop does\nstatus: open (proposed)\nwho decides: you\nno basis: top\nunchallenged: none\n',
  )
})

test('an option and a source print their kind and their own words', () => {
  expect(formatCard(newNode('o', { kind: 'option', title: 'Opt', whyNot: 'Too slow.' }))).toBe(
    '#o — Opt\nkind: option\nstatus: open\nwhy not: Too slow.\n',
  )
  expect(formatCard(newNode('s', { kind: 'source', title: 'Src', url: 'https://x.test', finding: 'Found.' }))).toBe(
    '#s — Src\nkind: source\nstatus: open\nurl: https://x.test\nfinding: Found.\n',
  )
})

test('each link prints its reason under it, and a held link is marked', () => {
  const links = [
    { from: 'a', to: 'b', type: 'depends_on' as const, why: 'a takes b', held: true },
    { from: 'c', to: 'a', type: 'supported_by' as const, why: '', held: false },
  ]
  expect(formatCard(card, links)).toBe(
    '#what — What shop does\nstatus: decided\n\nlinks:\n  #a --depends_on--> #b (held)\n    a takes b\n  #c --supported_by--> #a\n',
  )
})

test('a warning names the line and the rule, one per line set aside', () => {
  expect(formatWarnings([])).toBe('')
  expect(
    formatWarnings([
      { line: 3, rule: 'no node #x' },
      { line: 9, rule: 'bad' },
    ]),
  ).toBe('warning: log line 3 is set aside: no node #x\nwarning: log line 9 is set aside: bad\n')
})

test('the verb list aligns each usage with its summary', () => {
  expect(
    formatVerbList([
      { name: 'a', usage: 'a', summary: 'First' },
      { name: 'bb', usage: 'bb <x>', summary: 'Second' },
    ]),
  ).toBe('werk verbs:\n  a       First\n  bb <x>  Second\n')
  expect(formatVerbList([])).toBe('werk verbs:\n')
})

const at = {
  id: 'w/01',
  title: 'One',
  blockedBy: [],
  touches: [],
  cites: {},
  column: 'ready' as const,
  reason: '',
  builds: 0,
  passes: 0,
  cost: 0,
  spent: 0,
  free: 0,
  cap: 5,
  fingerprints: [],
  repeat: 0,
  masked: [],
  rulings: [],
  waived: [],
  blocks: 0,
  advice: [],
}

test('the board prints each column with its tickets, then the archived line with actor and reason, then each set-aside line', () => {
  const text = formatBoard({
    tickets: [
      at,
      { ...at, id: 'w/02', title: 'Two', column: 'blocked', reason: 'waits for w/01' },
      { ...at, id: 'w/03', title: 'Three', archived: { by: 'eryk', reason: 'not needed' } },
    ],
    setAside: [{ line: 7, type: 'board:planned', id: 'w/09', why: 'w/09 is in done' }],
    target: null,
    runs: [],
    plans: [],
    liveRuns: [],
    livePlans: [],
    pulsing: [],
    obligations: [],
    decisions: [],
  })
  expect(text).toBe(
    [
      'blocked (1)',
      '  w/02  Two  — waits for w/01',
      'ready (1)',
      '  w/01  One',
      'building (0)',
      'merging (0)',
      'done (0)',
      'archived (1)',
      '  w/03  Three  [ready]  archived by eryk: not needed',
      'set aside (1)',
      '  line 7: board:planned w/09: w/09 is in done',
      '',
    ].join('\n'),
  )
})

test('an empty board prints empty columns and no set-aside section; a set-aside line with no ticket omits the id', () => {
  expect(
    formatBoard({
      tickets: [],
      setAside: [],
      target: null,
      runs: [],
      plans: [],
      liveRuns: [],
      livePlans: [],
      pulsing: [],
      obligations: [],
      decisions: [],
    }),
  ).not.toContain('set aside')
  expect(
    formatBoard({
      tickets: [],
      setAside: [{ line: 1, type: 'board:target-set', why: 'x' }],
      target: null,
      runs: [],
      plans: [],
      liveRuns: [],
      livePlans: [],
      pulsing: [],
      obligations: [],
      decisions: [],
    }),
  ).toContain('  line 1: board:target-set: x')
})

test('a building ticket whose session runs is marked running, and a building ticket whose session does not run is not', () => {
  const building = { ...at, column: 'building' as const }
  const view = {
    tickets: [building, { ...building, id: 'w/02', title: 'Two' }],
    setAside: [],
    target: null,
    runs: [],
    plans: [],
    liveRuns: [],
    livePlans: [],
    pulsing: ['w/01'],
    obligations: [],
    decisions: [],
  }
  expect(formatBoard(view)).toContain('building (2)\n  w/01  One  [running]\n  w/02  Two\n')
})

test('the ticket operations are listed with their usage', () => {
  expect(formatSubverbList([{ name: 'list', usage: 'list', summary: 'Print' }])).toBe('werk ticket operations:\n  list  Print\n')
})

test('a card lists its kill criteria in the order they were recorded, each with its words and state, and names the basis it waits on', () => {
  const base = {
    form: 'revisit',
    source: '',
    metric: '',
    threshold: '',
    window: '',
    minSample: 0,
    text: '',
    reason: '',
    reviewDate: '',
    fallback: '',
    state: null,
    detail: '',
  } as const
  const kills = [
    { ...base, form: 'metric', source: 'billing', metric: 'churn', threshold: '5%', window: '30d', minSample: 100, state: 'monitored' },
    { ...base, form: 'no-metric', reason: 'slow', text: 'A proxy.', reviewDate: '2027-01-01', fallback: 'o', state: 'fired', detail: 'seen' },
    base,
  ] as const
  expect(formatCard({ ...card, kills: [...kills] }, [], ['t'])).toBe(
    [
      '#what — What shop does',
      'status: decided',
      'waits on: #t',
      '',
      'kill criteria:',
      '  1. metric — churn from billing, threshold 5%, window 30d, minimum sample 100 — [monitored]',
      '  2. no-metric — slow — A proxy. — review 2027-01-01 — fallback #o — [fired: seen]',
      '  3. revisit',
      '',
    ].join('\n'),
  )
})

test('a pending removal prints as one line, and the list of removals names what each took', () => {
  const card = newNode('x', { title: 'X', parent: 'what', pending: { kind: 'removal', reparent: true } })
  expect(formatCard(card)).toContain('pending: removal, its children move up\n')
  expect(formatCard({ ...card, pending: { kind: 'removal', reparent: false } })).toContain('pending: removal with its subtree\n')
  expect(formatRemoved([])).toBe('nothing is removed\n')
  expect(
    formatRemoved([
      { id: 'a', title: 'A', nodes: ['a', 'b'], reparented: ['c'] },
      { id: 'd', title: 'D', nodes: ['d'], reparented: [] },
    ]),
  ).toBe('#a — A (with #b), children moved up: #c\n#d — D\n')
})

test('a card prints its proof after the links: options with why-not, excerpts, sources, and proposed on a ghost item', () => {
  const pointer = { conversation: 'chat', session: 's', message: 1, start: 0, end: 5, speaker: 'person' as const, time: 't' }
  const out = formatCard(card, [], [], undefined, {
    options: [
      newNode('c:opt0', { kind: 'option', title: 'Per project', whyNot: 'Too coarse.', ghost: true }),
      newNode('c:opt1', { kind: 'option', title: 'Flat' }),
    ],
    excerpts: [newNode('c:ex0', { kind: 'excerpt', title: 'Seats count', pointer })],
    sources: [newNode('src', { kind: 'source', title: 'Interview', finding: 'Buyers count seats.' })],
  })
  expect(out).toBe(
    [
      '#what — What shop does',
      'status: decided',
      '',
      'Options',
      '  c:opt0  Per project  (proposed)',
      '    why not: Too coarse.',
      '  c:opt1  Flat',
      '',
      'Say',
      '  c:ex0  person: "Seats count"',
      '',
      'Ev',
      '  src  Interview',
      '    finding: Buyers count seats.',
      '',
    ].join('\n'),
  )
  expect(formatCard(card, [], [], undefined, { options: [], excerpts: [], sources: [] })).toBe('#what — What shop does\nstatus: decided\n')
})

test('a search prints id, status and title per match, or says nothing matches', () => {
  expect(formatMatches([])).toBe('no cards match\n')
  expect(formatMatches([{ card, hits: 2 }])).toBe('#what  decided  What shop does\n')
})

const stale: StaleTrace = {
  origin: 'x',
  kind: 'invalidated',
  why: 'Charging moves to usage.',
  at: '2026-10-10T08:00:00Z',
  line: 9,
  link: 'depends_on',
  linkWhy: 'Y takes the price.',
}
const paused: PausedTrace = { origin: 'p', why: 'Later.', at: '2026-10-10T08:00:00Z', via: ['q', 'r'], last: 'refines' }

test('a card page prints each mark with its trace', () => {
  const marks = { stale: [stale], paused: [paused], postponed: true }
  const text = formatCard({ ...card, id: 'y' }, [], [], marks)
  expect(text).toContain('postponed: its work waits')
  expect(text).toContain('STALE from #x, invalidated, 2026-10-10\n  Charging moves to usage.\n  #y -> #x: Y takes the price.\n')
  expect(text).toContain('PAUSED from #p, postponed, 2026-10-10\n  Later.\n  via #q, #r (nearest to #p first)\n  last hop: refines\n')
  expect(
    formatCard({ ...card, id: 'y' }, [], [], {
      stale: [{ ...stale, why: '', link: 'refines' }],
      paused: [{ ...paused, why: '', via: [] }],
      postponed: false,
    }),
  ).toContain('STALE from #x, invalidated, 2026-10-10\n  #y -> #x (its parent)\nPAUSED from #p, postponed, 2026-10-10\n  last hop: refines\n')
})

test('the marks list prints two lines per entry, and says so when nothing is marked', () => {
  expect(formatMarkList([])).toBe('nothing is marked\n')
  const text = formatMarkList([
    { kind: 'stale', id: 'y', title: 'Y', stale, waitsOn: [] },
    { kind: 'stale', id: 'z', title: 'Z', stale: { ...stale, why: '' }, waitsOn: [] },
    { kind: 'paused', id: 'q', title: 'Q', paused, waitsOn: [] },
    { kind: 'paused', id: 'r', title: 'R', paused: { ...paused, via: [] }, waitsOn: [] },
    { kind: 'waiting', id: 'w', title: 'W', waitsOn: ['y', 'q'] },
  ])
  expect(text).toBe(
    [
      'stale #y — Y',
      '  from #x, invalidated, 2026-10-10: Charging moves to usage.',
      'stale #z — Z',
      '  from #x, invalidated, 2026-10-10',
      'paused #q — Q',
      '  from #p, postponed, 2026-10-10, via #q, #r, last hop refines',
      'paused #r — R',
      '  from #p, postponed, 2026-10-10, last hop refines',
      'waiting #w — W',
      '  waits on #y, #q',
      '',
    ].join('\n'),
  )
})

test('a pending change of words prints as one inline diff of the title, who decides, the why, the body and each link reason', () => {
  const x = newNode('x', {
    title: 'We charge per seat',
    why: 'Old why.',
    body: 'one\n\ntwo',
    who: 'you',
    parent: 'what',
    status: 'decided',
    pending: {
      kind: 'words',
      title: 'We charge per user',
      why: 'New why.',
      ops: [
        { tag: 'kept', old: 'one' },
        { tag: 'removed', old: 'two' },
        { tag: 'new', new: 'three' },
      ],
      who: 'me',
      noBasis: 'A root.',
      reasons: [{ to: 'q', why: 'X takes the rule of Q.' }],
    },
  })
  const text = formatCard(x, [{ from: 'x', to: 'q', type: 'depends_on', why: 'X takes Q.', held: false }])
  expect(text).toContain('title: We charge per [-seat-]{+user+}\n')
  expect(text).toContain('who decides: [-you-]{+me+}\n')
  expect(text).toContain('no basis: {+A root.+}\n')
  expect(text).toContain('\n\n[-Old -]{+New +}why.\n\none\n\n[-two-]\n\n{+three+}\n')
  expect(text).toContain('link #x --depends_on--> #q\n  X takes {+the rule of +}Q.')
  expect(text).not.toContain('\n\nOld why.\n')
})
