import { afterEach, expect, test } from 'bun:test'
import { readRecords } from '@werk/fake-agent'
import { edit, reply, result, runProject, say, ticketText } from './run-testkit.ts'
import { call } from './wire-client.ts'

type Project = Awaited<ReturnType<typeof runProject>>
const projects: Project[] = []
afterEach(async () => {
  for (const p of projects.splice(0)) await p.cleanup()
})
const open = async (options: Parameters<typeof runProject>[0]) => {
  const p = await runProject(options)
  projects.push(p)
  return p
}
const GREEN = { test: 'true' }
const touching = (title: string, touches: string, blockedBy = '') => ticketText(title, blockedBy).replace(/touches: .*/, `touches: ${touches}`)
const TICKETS = { '01-one.md': touching('One', 'one'), '02-two.md': touching('Two', 'two', '1') }

/** The call of a builder that records a decision for the ticket it builds. It names the real map, because a builder's own `werk` works on a scratch map. */
const DECIDE =
  'WERK_REAL_MAP=1 werk decide app/01 --question "How many retries?" --option "Three — enough" --option "Five — a stuck ticket burns twice the passes" --chosen Three --rule "A payment is retried three times." --why "Three is enough." --review "A payment needs more than three tries" --card app'
const builds = () => [{ run: DECIDE }, edit('one.txt', '1\n'), result()]

test('a build start writes an obligation that names its ticket and cited cards, a decision closes it, and a record of the cards followed closes the other', async () => {
  const p = await open({ tickets: TICKETS, targets: GREEN, replies: [builds(), reply({ 'two.txt': '2\n' })] })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.err).toBe('')
  const board = await p.board()
  const [one, two] = board.obligations
  expect(one).toMatchObject({ ticket: 'app/01', run: 'app.r1', cards: ['app'], status: 'decided', decisions: 1 })
  expect(two).toMatchObject({ ticket: 'app/02', status: 'open', decisions: 0 })
  expect(one?.id).toMatch(/^build-app-01-\d+$/)

  // The builder's prompt names its obligation and both ways to close it.
  const prompts = readRecords(p.scriptPath).filter((r) => r.kind === 'message' && r.role === 'builder')
  expect(prompts[0]?.text).toContain(`card obligation, \`${one?.id}\``)
  expect(prompts[0]?.text).toContain('WERK_REAL_MAP=1 werk followed')

  const closed = await p.run(['followed', two?.id as string, '--cards', '#app'])
  expect(closed.err).toBe('')
  expect(closed.out).toContain(`closed ${two?.id}: no new decision, #app followed`)
  expect((await p.board()).obligations[1]).toMatchObject({ status: 'followed', followed: ['app'] })
  const again = await p.run(['followed', two?.id as string, '--cards', 'app'])
  expect(again.code).toBe(1)
  expect(again.err).toContain('closed already')
})

test('a record of the cards followed is refused for an unknown obligation, a ghost or an unknown card, and a call with no cards is unreadable', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [reply({ 'one.txt': '1\n' })] })
  await p.run(['run', 'app', '--wait'])
  const id = (await p.board()).obligations[0]?.id as string
  expect((await p.run(['followed', 'nope', '--cards', 'app'])).err).toContain('no obligation nope')
  expect((await p.run(['followed', id, '--cards', 'missing'])).err).toContain('no card #missing in the map')
  expect((await p.run(['followed', id, '--cards', 'app,what,'])).code).toBe(0)
  const noCards = await p.run(['followed', id])
  expect(noCards.code).toBe(2)
  expect(noCards.err).toContain('--cards')
})

test('a one-option decision with no statement is refused, and the refusal prints the call that fixes it', async () => {
  const one = DECIDE.replace(/ --option "Five[^"]*"/, '').replace(' --chosen Three', ' --chosen Three')
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [[{ run: one }, edit('one.txt', '1\n'), result()]] })
  await p.run(['run', 'app', '--wait'])
  const record = readRecords(p.scriptPath).find((r) => r.kind === 'run')
  expect(record?.code).toBe(1)
  expect(record?.text).toContain('needs the statement that no other option was weighed')
  expect(record?.text).toContain('werk decide app/01 --question "How many retries?" --option "Three — enough" --chosen "Three"')
  expect(record?.text).toContain('--unchallenged "<why no other option was weighed>"')
  expect((await p.board()).decisions).toEqual([])
})

test('a later build in the same run receives an earlier build decision in its prompt, and the grader gets it too', async () => {
  const p = await open({ tickets: TICKETS, targets: GREEN, replies: [builds(), reply({ 'two.txt': '2\n' })] })
  await p.run(['run', 'app', '--wait'])
  const launches = readRecords(p.scriptPath).filter((r) => r.kind === 'message')
  const builder = launches.filter((r) => r.role === 'builder')
  expect(builder[0]?.text).not.toContain('Decisions made during this run')
  expect(builder[1]?.text).toContain('- app/01 d1: A payment is retried three times. Three is enough.')
  const graders = launches.filter((r) => r.role === 'grader')
  expect(graders[0]?.text).not.toContain('Decisions made during this run')
  expect(graders[1]?.text).toContain('- app/01 d1: A payment is retried three times.')
  // Every decided card is listed by id and title, so a builder can see what the map already holds.
  expect(builder[0]?.text).toContain('- #app — app')
})

test('at the run end each decision is a decided ghost under its card, with its kill criterion and its rejected option, and the digest lists it', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [builds()] })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.out).toContain('## Cards the run proposed\n- #app-01-d1: A payment is retried three times.')
  const shown = await call(p.url, 'map.show', { id: 'app-01-d1' })
  expect(shown.card).toMatchObject({
    ghost: true,
    status: 'decided',
    who: 'you',
    parent: 'app',
    title: 'A payment is retried three times.',
    why: 'Three is enough.',
  })
  expect(shown.card.kills).toMatchObject([{ form: 'manual', text: 'A payment needs more than three tries' }])
  expect(shown.proof.options.map((o) => [o.id, o.title, o.whyNot])).toEqual([['app-01-d1:opt1', 'Five', 'a stuck ticket burns twice the passes']])
  expect((await p.board()).runs[0]?.proposed).toEqual(['app-01-d1'])
})

test('a run with no decision proposes no card and starts no review', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [reply({ 'one.txt': '1\n' })] })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.out).not.toContain('Cards the run proposed')
  expect(readRecords(p.scriptPath).some((r) => r.role === 'run-review')).toBe(false)
})

test('the run review discards a card and proposes a reworked one, and both show in the digest groups', async () => {
  const review = [
    { run: 'werk discard app-01-d1' },
    { run: 'werk add app-retries --title "A payment is retried three times, in every flow." --why "The rule is general." --parent app' },
    say(
      [
        '{"group": "Payments", "card": "app-retries", "sentence": "The retry rule, now general.", "change": "reworked: discarded #app-01-d1, proposed #app-retries"}',
        '{"group": "Payments", "card": "app-01-d1", "sentence": "The first form of the rule.", "change": "discarded"}',
      ].join('\n'),
    ),
    result(0.1),
  ]
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [builds()], runReviews: [review] })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.err).toBe('')
  const launch = readRecords(p.scriptPath).find((r) => r.kind === 'message' && r.role === 'run-review')
  expect(launch?.text).toContain('- #app-01-d1 — A payment is retried three times. (refines #app)')
  expect(launch?.text).toContain('never run `werk accept`')
  expect(ran.out).toContain(
    '## Cards the run proposed\n### Payments\n- #app-retries: The retry rule, now general. (reworked: discarded #app-01-d1, proposed #app-retries)\n- #app-01-d1: The first form of the rule. (discarded)\nThe review discarded #app-01-d1; proposed #app-retries.',
  )
  expect((await call(p.url, 'map.show', { id: 'app-retries' })).card).toMatchObject({ ghost: true, parent: 'app' })
  await expect(call(p.url, 'map.show', { id: 'app-01-d1' })).rejects.toThrow('no card #app-01-d1')
  expect((await p.board()).runs[0]).toMatchObject({ gate: 'open' })
})

test('an accept that carries the session tag of the review ends it and drops its result', async () => {
  const review = [
    { run: 'werk add app-sneaky --title "A card" --why "w" --parent app' },
    { run: 'werk accept app-sneaky --actor you' },
    { wait: 60000 },
    say('{"group": "G", "card": "app-sneaky", "sentence": "Ignored."}'),
    result(),
  ]
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [builds()], runReviews: [review] })
  const started = Date.now()
  const ran = await p.run(['run', 'app', '--wait'])
  expect(Date.now() - started).toBeLessThan(30000)
  expect(ran.out).toContain('The review was ended by an accept that carried its session tag. Its result is dropped.')
  expect(ran.out).not.toContain('Ignored.')
  expect(ran.out).toContain('The review proposed #app-sneaky.')
  expect((await p.board()).runs[0]?.gate).toBe('open')
})
