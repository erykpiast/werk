import { afterEach, expect, test } from 'bun:test'
import { appendFileSync, readFileSync } from 'node:fs'
import { mapPaths } from './mapfolder.ts'
import { serve, tmpProject, werk } from './testkit.ts'

const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function open() {
  const project = tmpProject('shop')
  cleanups.push(project.dispose)
  const server = await serve(project.dir)
  cleanups.push(server.stop)
  const run = (...args: string[]) => werk(project.dir, args)
  const log = () =>
    readFileSync(mapPaths(project.dir).log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>)
  return { ...project, run, log }
}

const add = (id: string, ...rest: string[]) => ['add', id, '--title', id.toUpperCase(), ...rest]

test('an added card prints as proposed, shows as proposed under what, and a second add of the id fails with exit 1', async () => {
  const { run, log } = await open()
  const first = await run(...add('x', '--why', 'Because.'))
  expect(first.code).toBe(0)
  expect(first.out).toContain('proposed #x (card) — X')
  expect((await run('show', 'x')).out).toBe('#x — X\nstatus: open (proposed)\nparent: #what\n\nBecause.\n')

  const before = log().length
  const second = await run(...add('x'))
  expect(second.code).toBe(1)
  expect(second.err).toContain('#x is already proposed')
  expect(log()).toHaveLength(before)
})

test('every event records its actor, and the session tag only when the environment has one', async () => {
  const { run, log, dir } = await open()
  await run(...add('x'))
  await werk(dir, add('y'), { WERK_SESSION: 'build-7' })
  await run('accept', 'x', '--actor', 'you')
  const events = log().filter((e) => e.type !== 'map:root-added')
  expect(events.map((e) => [e.id, e.actor, e.session])).toEqual([
    ['x', 'agent', undefined],
    ['y', 'agent', 'build-7'],
    ['x', expect.stringMatching(/^person:/), undefined],
  ])
})

test('accept without the person as actor exits 1 and appends nothing, and an id with a hash sign works the same', async () => {
  const { run, log } = await open()
  await run(...add('x'))
  const before = log().length
  const refused = await run('accept', 'x')
  expect(refused.code).toBe(1)
  expect(refused.err).toContain('only the person accepts a ghost')
  expect(log()).toHaveLength(before)
  expect((await run('accept', '#x', '--actor', 'you')).code).toBe(0)
  expect((await run('show', '#x')).out).toContain('status: open\n')
})

test('an unreadable call exits 2 with the usage line, and a refused call exits 1 and prints the rule', async () => {
  const { run } = await open()
  const noTitle = await run('add', 'x')
  expect(noTitle.code).toBe(2)
  expect(noTitle.err).toContain('missing flag --title')
  expect(noTitle.err).toContain('usage: werk add <id> --title')
  expect((await run('link', 'a')).code).toBe(2)
  expect((await run('add', 'x', '--title', 'X', '--bogus', 'y')).code).toBe(2)
  expect((await run('add', 'x', '--title', 'X', '--actor', 'nobody')).code).toBe(2)
  expect((await run('edit', 'x', '--no-basis')).code).toBe(2)
  const refused = await run(...add('y', '--status', 'decided'))
  expect(refused.code).toBe(1)
  expect(refused.err).toContain('never added decided')
})

test('a real card under a ghost, a refines loop and a depends_on link to an ancestor are refused and append nothing', async () => {
  const { run, log } = await open()
  await run(...add('g'))
  await run(...add('r'))
  await run('accept', 'r', '--actor', 'you')
  await run(...add('c', '--parent', 'g'))
  const before = log().length

  const under = await run('move', 'r', '--parent', 'g')
  expect(under.code).toBe(1)
  expect(under.err).toContain('a real card never sits under a ghost')
  const loop = await run('move', 'g', '--parent', 'c')
  expect(loop.code).toBe(1)
  expect(loop.err).toContain('would close a loop')
  const ancestor = await run('link', 'c', 'g', '--type', 'depends_on', '--why', 'c takes g')
  expect(ancestor.code).toBe(1)
  expect(ancestor.err).toContain('an ancestor')
  const noWhy = await run('link', 'c', 'r', '--type', 'depends_on')
  expect(noWhy.code).toBe(1)
  expect(noWhy.err).toContain('needs a why')
  expect(log()).toHaveLength(before)
})

test('accepting a ghost child of a ghost parent makes both real, and its held links go live', async () => {
  const { run } = await open()
  await run(...add('p'))
  await run(...add('c', '--parent', 'p'))
  await run(...add('o'))
  await run('accept', 'o', '--actor', 'you')
  const held = await run('link', 'c', 'o', '--type', 'depends_on', '--why', 'c takes o')
  expect(held.out).toContain('(held')
  expect((await run('show', 'o')).out).toContain('#c --depends_on--> #o (held)\n    c takes o')

  const accepted = await run('accept', 'c', '--actor', 'you')
  expect(accepted.out).toBe('accepted #p, #c\n')
  expect((await run('show', 'p')).out).toContain('status: open\n')
  expect((await run('show', 'c')).out).toContain('status: open\n')
  const live = (await run('show', 'o')).out
  expect(live).toContain('#c --depends_on--> #o\n')
  expect(live).not.toContain('(held)')
})

test('discarding a ghost card drops its ghost options and keeps a ghost source that another card cites', async () => {
  const { run } = await open()
  await run(...add('c'))
  await run(...add('d'))
  await run(...add('o', '--kind', 'option', '--why_not', 'Too slow.'))
  await run('link', 'o', 'c', '--type', 'alternative_to')
  await run(...add('t', '--kind', 'source', '--finding', 'Churn.'))
  await run(...add('s', '--kind', 'source', '--finding', 'Survey.', '--url', 'https://x.test'))
  await run('link', 'c', 't', '--type', 'supported_by')
  await run('link', 'c', 's', '--type', 'supported_by')
  await run('link', 'd', 's', '--type', 'supported_by')

  const discarded = await run('discard', '#c')
  expect(discarded.out).toBe('discarded #o, #t, #c\n')
  expect((await run('show', 'o')).code).toBe(1)
  expect((await run('show', 't')).code).toBe(1)
  expect((await run('show', 'c')).code).toBe(1)
  expect((await run('show', 's')).out).toContain('status: open (proposed)')

  const accepted = await run('accept', 'd', '--actor', 'you')
  expect(accepted.out).toBe('accepted #d, #s\n')
  expect((await run('show', 'd')).out).toContain('#d --supported_by--> #s\n')
})

test('retitle and edit change an open card with one event each, and refuse a ghost and a decided card', async () => {
  const { run, log } = await open()
  await run(...add('x'))
  const ghost = await run('retitle', 'x', 'New title')
  expect(ghost.code).toBe(1)
  expect(ghost.err).toContain('discard it with werk discard x, then propose it again')
  expect((await run('edit', 'x', '--body', 'B')).code).toBe(1)
  expect((await run('edit', 'x', '--who', 'you')).code).toBe(0)

  await run('accept', 'x', '--actor', 'you')
  const before = log().length
  expect((await run('retitle', 'x', '#New title')).code).toBe(0)
  expect((await run('edit', 'x', '--body', 'Body.', '--why', 'Why.')).code).toBe(0)
  expect(log()).toHaveLength(before + 2)
  expect((await run('edit', 'x', '--body', 'B', '--who', 'me')).err).toContain('words or settings, not both')
  expect((await run('show', 'x')).out).toBe('#x — #New title\nstatus: open\nwho decides: you\nparent: #what\n\nWhy.\n\nBody.\n')
  expect((await run('retitle', 'what', 'Other')).err).toContain('is decided and frozen')
})

test('unlink removes a link, move places a card, and a move that makes a link lineage removes it', async () => {
  const { run } = await open()
  await run(...add('a'))
  await run(...add('b'))
  await run('link', 'b', 'a', '--type', 'depends_on', '--why', 'b takes a')
  expect((await run('unlink', 'b', 'a', '--type', 'depends_on')).code).toBe(0)
  expect((await run('unlink', 'b', 'a', '--type', 'depends_on')).err).toContain('no depends_on link')
  await run('link', 'b', 'a', '--type', 'depends_on', '--why', 'b takes a')
  await run('link', 'b', 'a', '--type', 'depends_on', '--why', 'b takes the sizes of a')
  expect((await run('show', 'a')).out).toContain('b takes the sizes of a')
  expect((await run('move', 'b', '--parent', 'a')).code).toBe(0)
  const shown = (await run('show', 'a')).out
  expect(shown).not.toContain('depends_on')
  expect(shown).toContain('#b --refines--> #a')
})

test('a hand-written broken line is set aside, named with its line number on each read, and the rest of the map still shows', async () => {
  const { run, dir } = await open()
  await run(...add('x'))
  const log = mapPaths(dir).log
  appendFileSync(log, 'this is not json\n')
  appendFileSync(log, `${JSON.stringify({ type: 'map:linked', at: 't', actor: 'hand', from: 'x', to: 'nope', link: 'depends_on', why: 'r' })}\n`)
  await run(...add('y'))
  for (const id of ['x', 'y']) {
    const shown = await run('show', id)
    expect(shown.code).toBe(0)
    expect(shown.out).toStartWith(
      'warning: log line 4 is set aside: the line is not valid JSON\nwarning: log line 5 is set aside: no node #nope in the map\n#',
    )
    expect(shown.out).toContain(`#${id} — ${id.toUpperCase()}`)
  }
})

test('an accept writes one event per node, parents before children', async () => {
  const { run, log } = await open()
  await run(...add('p'))
  await run(...add('c', '--parent', 'p'))
  await run('accept', 'c', '--actor', 'you')
  expect(
    log()
      .filter((e) => e.type === 'map:accepted')
      .map((e) => e.id),
  ).toEqual(['p', 'c'])
})

test('deciding a bare card fails once with every missing fact, and the four fixes make the decide pass', async () => {
  const { run, log } = await open()
  await run(...add('p'))
  await run('accept', 'p', '--actor', 'you')
  await run(...add('x', '--parent', 'p'))
  const before = log().length
  const refused = await run('status', 'x', 'decided')
  expect(refused.code).toBe(1)
  for (const fact of ['- who:', '- basis:', '- option:', '- kill:']) expect(refused.err).toContain(fact)
  expect(refused.err).toContain('werk edit x --who you')
  expect(refused.err).toContain('werk kill x --form manual')
  expect(log()).toHaveLength(before)

  await run('status', 'p', 'proto')
  await run('edit', 'p', '--who', 'me')
  await run('kill', 'p', '--form', 'revisit')
  expect((await run('status', 'p', 'decided')).code).toBe(0)
  await run('edit', 'x', '--who', 'you')
  await run(...add('x:opt0', '--kind', 'option', '--why_not', 'Too slow.'))
  await run('link', 'x:opt0', 'x', '--type', 'alternative_to')
  expect((await run('kill', 'x', '--form', 'manual')).code).toBe(1)
  expect((await run('kill', 'x', '--form', 'manual', '--text', 'Try it by hand.', '--fallback', 'x:opt0')).code).toBe(0)
  const decided = await run('status', 'x', 'decided')
  expect(decided.code).toBe(0)
  const shown = (await run('show', 'x')).out
  expect(shown).toContain('status: decided (proposed)')
  expect(shown).toContain('kill criteria:\n  1. manual — Try it by hand. — fallback #x:opt0')
  expect((await run('kill-state', 'x', '1', 'fired', '--detail', 'seen once')).code).toBe(0)
  expect((await run('show', 'x')).out).toContain('[fired: seen once]')
  expect((await run('accept', 'x', '--actor', 'you')).code).toBe(0)
  expect((await run('show', 'x')).out).toContain('status: decided\n')
})

test('a depends_on target that is open fails the decide and is named, and the card shows what it waits on', async () => {
  const { run } = await open()
  await run(...add('t'))
  await run(...add('x', '--who', 'me'))
  await run('link', 'x', 't', '--type', 'depends_on', '--why', 'X takes the rule of T.')
  await run('kill', 'x', '--form', 'revisit')
  const refused = await run('status', 'x', 'decided')
  expect(refused.code).toBe(1)
  expect(refused.err).toContain('#t (open)')
  expect((await run('show', 'x')).out).toContain('waits on: #t')
})

test('a waiver flag with no reason is refused with the form that works', async () => {
  const { run } = await open()
  await run(...add('x'))
  const bare = await run('edit', 'x', '--unchallenged')
  expect(bare.code).toBe(2)
  expect(bare.err).toContain('[--unchallenged <why>]')
  const empty = await run('edit', 'x', '--no-basis', '')
  expect(empty.code).toBe(1)
  expect(empty.err).toContain('werk edit x --no-basis "<the reason in words>"')
})

test('a kill call that lacks the words of its form is refused with the command that works', async () => {
  const { run, log } = await open()
  await run(...add('x'))
  const before = log().length
  const refused = await run('kill', 'x', '--form', 'metric', '--metric', 'churn')
  expect(refused.code).toBe(1)
  expect(refused.err).toContain('werk kill x --form metric --source')
  expect(log()).toHaveLength(before)
  expect((await run('kill', 'x')).err).toContain('names its form')
  expect((await run('kill', 'x', '--clear')).code).toBe(0)
})

test('a removal by the person takes the subtree, a restore brings it back, and removed lists what is out', async () => {
  const { run, log } = await open()
  for (const id of ['p', 'c']) await run(...add(id, ...(id === 'c' ? ['--parent', 'p'] : [])))
  await run('accept', 'c', '--actor', 'you')
  await run('accept', 'p', '--actor', 'you')
  expect((await run('removed')).out).toBe('nothing is removed\n')
  const removed = await run('remove', 'p', '--actor', 'you')
  expect(removed.out).toContain('removed #p, #c')
  expect((await run('removed')).out).toBe('#p — P (with #c)\n')
  const shown = await run('show', 'c')
  expect(shown.code).toBe(1)
  expect(shown.err).toContain('#c is removed with #p: werk restore p')

  const before = log().length
  const link = await run('link', 'what', 'p', '--type', 'depends_on', '--why', 'r')
  expect(link.code).toBe(1)
  expect(link.err).toContain('werk restore p')
  const again = await run(...add('p'))
  expect(again.code).toBe(1)
  expect(again.err).toContain('werk restore p')
  expect((await run('restore', 'c')).err).toContain('went out with #p')
  expect(log()).toHaveLength(before)

  expect((await run('restore', 'p')).out).toContain('restored #p, #c')
  expect((await run('show', 'c')).out).toContain('parent: #p')
})

test('an agent proposes a removal that waits on the card until the person accepts it, and a discard drops it', async () => {
  const { run } = await open()
  await run(...add('p'))
  await run('accept', 'p', '--actor', 'you')
  expect((await run('remove', 'p')).out).toContain('until the person accepts it')
  expect((await run('show', 'p')).out).toContain('pending: removal with its subtree')
  expect((await run('remove', 'p')).err).toContain('already has a pending change')
  expect((await run('discard', 'p')).out).toContain('the card stays')
  expect((await run('show', 'p')).out).not.toContain('pending')
  await run('remove', 'p', '--reparent')
  expect((await run('accept', 'p', '--actor', 'you')).out).toContain('accepted the removal of #p')
  expect((await run('removed')).out).toBe('#p — P\n')
  expect((await run('restore', 'p')).code).toBe(0)
  expect((await run('show', 'p')).out).not.toContain('pending')
})

test('the top card is never removed, and a ghost is discarded and not removed', async () => {
  const { run, log } = await open()
  await run(...add('g'))
  const before = log().length
  expect((await run('remove', 'what', '--actor', 'you')).err).toContain('top card')
  expect((await run('remove', 'g', '--actor', 'you')).err).toContain('discarded, not removed')
  expect(log()).toHaveLength(before)
})

test('a note on a ghost shows in the inbox with its card and position, and a window cuts it', async () => {
  const { run } = await open()
  await run(...add('x'))
  expect((await run('say', 'x', 'First.')).code).toBe(0)
  await run('say', '#x', 'Second.', '--actor', 'you')
  await run('say', 'x', 'Third.')
  const all = await run('inbox')
  expect(all.out).toMatch(/^4 {2}#x {2}agent\nFirst\.\n\n5 {2}#x {2}person:/)
  expect(all.out).toContain('Second.')
  const window = await run('inbox', '--since', '5', '-n', '1')
  expect(window.out).toContain('5  #x')
  expect(window.out).toContain('Second.')
  expect(window.out).not.toContain('First.')
  expect(window.out).not.toContain('Third.')
  expect((await run('inbox', '-n', '0')).code).toBe(2)
})

test('after a discard and a new proposal, the old note is about earlier words and a new note is not', async () => {
  const { run } = await open()
  await run(...add('x'))
  await run('say', 'x', 'Old.')
  await run('discard', 'x')
  await run(...add('x'))
  await run('say', 'x', 'New.')
  const out = (await run('inbox')).out
  expect(out).toMatch(/#x {2}agent {2}\(about earlier words\)\nOld\./)
  expect(out).toMatch(/#x {2}agent\nNew\./)
})

test('a note on an id that is not in the map is refused and appends nothing', async () => {
  const { run, log } = await open()
  const before = log().length
  const refused = await run('say', 'nope', 'Hello.')
  expect(refused.code).toBe(1)
  expect(refused.err).toContain('no node #nope')
  expect(log()).toHaveLength(before)
  expect((await run('inbox')).out).toBe('no notes\n')
})

/** A real decided card: added, linked to each target, decided and accepted. */
async function settle(run: (...args: string[]) => Promise<{ out: string; err: string; code: number }>, id: string, ...targets: string[]) {
  await run(...add(id, '--who', 'me'))
  for (const target of targets) await run('link', id, target, '--type', 'depends_on', '--why', `${id} takes ${target}.`)
  await run('kill', id, '--form', 'revisit')
  expect((await run('status', id, 'decided')).code).toBe(0)
  expect((await run('accept', id, '--actor', 'you')).code).toBe(0)
}

test('a reopen marks the next hop stale, stale lists it with its trace, and a confirm with every link clears it', async () => {
  const { run, log } = await open()
  await settle(run, 'a')
  await settle(run, 'd')
  await settle(run, 'b', 'a', 'd')
  await settle(run, 'c', 'b')
  const reopened = await run('reopen', 'a', '--why', 'Charging moves to usage.')
  expect(reopened.out).toContain('#a is reopened as invalidated')
  expect(reopened.out).toContain('marked stale: #b')
  const list = (await run('stale')).out
  expect(list).toContain('stale #b — B\n  from #a, invalidated, ')
  expect(list).toContain('Charging moves to usage.')
  expect(list).not.toContain('#c —')
  expect((await run('show', 'b')).out).toContain('  #b -> #a: b takes a.')
  expect((await run('rederive', 'b', '--confirm', 'a')).err).toContain('werk rederive b --confirm a,d')
  expect((await run('rederive', 'b', '--confirm', 'a,d')).err).toContain('does not hold')
  await run('status', 'a', 'decided')
  const before = log().length
  expect((await run('rederive', 'c')).out).toContain('no stale mark')
  expect(log()).toHaveLength(before)
  const confirmed = await run('rederive', 'b', '--confirm', 'a,d', '--status', 'decided')
  expect(confirmed.code).toBe(0)
  expect((await run('stale')).out).toBe('nothing is marked\n')
})

test('a card linked after the reopen carries no mark and waits, and the list names its basis', async () => {
  const { run } = await open()
  await settle(run, 'a')
  await run('reopen', 'a')
  await run(...add('n'))
  await run('link', 'n', 'a', '--type', 'depends_on', '--why', 'N takes A.')
  await run('accept', 'n', '--actor', 'you')
  const list = (await run('stale')).out
  expect(list).toBe('waiting #n — N\n  waits on #a\n')
  expect((await run('stale', '--kind', 'stale')).out).toBe('nothing is marked\n')
  expect((await run('stale', '--kind', 'other')).code).toBe(2)
  expect((await run('show', 'n')).out).toContain('waits on: #a')
})

test('a postponement pauses a card two hops away, and deciding the card again clears the pause', async () => {
  const { run } = await open()
  await settle(run, 'p')
  await settle(run, 'm', 'p')
  await settle(run, 'q', 'm')
  const postponed = await run('reopen', 'p', '--reason', 'postponed', '--why', 'Not now.')
  expect(postponed.out).toContain('paused: #m, #q')
  const list = (await run('stale', '--kind', 'paused')).out
  expect(list).toContain('paused #q — Q\n  from #p, postponed, ')
  expect(list).toContain('via #m')
  expect((await run('show', 'p')).out).toContain('postponed: its work waits')
  expect((await run('show', 'q')).out).toContain('PAUSED from #p, postponed')
  expect((await run('status', 'p', 'decided')).code).toBe(0)
  expect((await run('stale')).out).toBe('nothing is marked\n')
  expect((await run('reopen', 'what')).code).toBe(1)
})

/** Q is decided by me with a body of two blocks, D depends on Q, and both are real. */
async function decidedPair(run: (...args: string[]) => Promise<{ code: number; out: string; err: string }>) {
  await run(...add('q', '--who', 'me', '--why', 'Old why.', '--body', 'one\n\ntwo'))
  await run(...add('d', '--who', 'me'))
  await run('link', 'd', 'q', '--type', 'depends_on', '--why', 'D takes Q.')
  for (const id of ['q', 'd']) {
    await run('kill', id, '--form', 'revisit')
    await run('status', id, 'decided')
    await run('accept', id, '--actor', 'you')
  }
}

test('a decided card is frozen, a proposal shows as one inline diff, and its accept is an amend that marks the next hop', async () => {
  const { run } = await open()
  await decidedPair(run)

  const retitle = await run('retitle', 'q', 'New')
  expect(retitle.code).toBe(1)
  expect(retitle.err).toContain('werk propose q')
  expect((await run('link', 'd', 'q', '--type', 'depends_on', '--why', 'Another.')).err).toContain('werk propose d --depends-why q=')

  const leaves = await run('propose', 'q', '--ops', '[{"tag":"kept","old":"one"}]')
  expect(leaves.code).toBe(1)
  expect(leaves.err).toContain('"two"')

  const ops = '[{"tag":"kept","old":"one"},{"tag":"elaborated","old":"two","new":"two, said better"},{"tag":"new","new":"three"}]'
  expect((await run('propose', 'q', '--why', 'New why.', '--ops', ops)).code).toBe(0)
  expect((await run('propose', 'q', '--why', 'Again.')).err).toContain('already has a pending change')
  const shown = (await run('show', 'q')).out
  expect(shown).toContain('[-Old -]{+New +}why.')
  expect(shown).toContain('one\n\n[-two-]{+two, said better+}\n\n{+three+}')

  expect((await run('accept', 'q', '--actor', 'you')).out).toContain('an amend')
  const after = (await run('show', 'q')).out
  expect(after).toContain('status: decided')
  expect(after).toContain('New why.')
  expect(after).not.toContain('pending')
  const stale = (await run('show', 'd')).out
  expect(stale).toContain('STALE from #q, amended')
  expect(stale).toContain('New why.')
})

test('a new reason on a link is staged, shown on the link, and replaces the reason on accept; a discard drops it', async () => {
  const { run } = await open()
  await decidedPair(run)
  expect((await run('propose', 'd', '--depends-why', 'zz=Because.')).err).toContain('#d depends on #q')
  expect((await run('propose', 'd', '--depends-why', 'q=')).err).toContain('is empty')
  expect((await run('propose', 'd', '--depends-why', 'q=D takes the new rule of Q.')).code).toBe(0)
  expect((await run('show', 'd')).out).toContain('link #d --depends_on--> #q\n  D takes {+the new rule of +}Q.')
  expect((await run('discard', 'd')).out).toContain('the card keeps its words')
  expect((await run('show', 'd')).out).not.toContain('pending')
  await run('propose', 'd', '--depends-why', 'q=D takes the new rule of Q.')
  await run('accept', 'd', '--actor', 'you')
  expect((await run('show', 'd')).out).toContain('D takes the new rule of Q.')
})
