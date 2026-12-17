import { afterEach, expect, test } from 'bun:test'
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
  await run('add', 'price', '--title', 'We charge per seat', '--why', 'Seats are counted')
  await run('add', 'price:opt0', '--kind', 'option', '--title', 'We charge per project', '--why_not', 'Projects vary in size')
  await run('link', 'price:opt0', 'price', '--type', 'alternative_to')
  return run
}

test('show prints an option with its why-not under Options, marked proposed while a ghost', async () => {
  const run = await open()
  const out = (await run('show', 'price')).out
  expect(out).toContain('Options\n  price:opt0  We charge per project  (proposed)\n    why not: Projects vary in size')
  expect(out).not.toContain('Say')
  expect(out).not.toContain('Ev\n')
})

test('show with no id prints the first top card', async () => {
  const run = await open()
  expect((await run('show')).out).toContain('#what')
})

test('search with two terms returns cards that hold both, and a ghost never matches', async () => {
  const run = await open()
  expect((await run('search', 'seat', 'counted')).out).toBe('no cards match\n')
  await run('accept', 'price', '--actor', 'you')
  expect((await run('search', 'seat', 'counted')).out).toBe('#price  open  We charge per seat\n')
  expect((await run('search', 'seat', 'nothing')).out).toBe('no cards match\n')
})

test('search with no term lists only decided cards', async () => {
  const run = await open()
  await run('accept', 'price', '--actor', 'you')
  const out = (await run('search')).out
  expect(out).toContain('#what  decided')
  expect(out).not.toContain('#price')
})

test('search refuses a term that is not a pattern', async () => {
  const run = await open()
  expect((await run('search', 'a(')).code).toBe(1)
})

/** A decided card under `what`, decided by me with a revisit criterion. */
async function decide(run: Awaited<ReturnType<typeof open>>, id: string, parent: string) {
  await run('add', id, '--title', id, '--why', `Why ${id}`, '--parent', parent, '--who', 'me')
  await run('accept', id, '--actor', 'you')
  await run('kill', id, '--form', 'revisit')
  expect((await run('status', id, 'decided')).code).toBe(0)
}

test('show prints a rollup line for the card and again after each incoming refines row, and none for a leaf', async () => {
  const run = await open()
  await run('accept', 'price', '--actor', 'you')
  await run('edit', 'price', '--who', 'me')
  await run('kill', 'price', '--form', 'revisit')
  expect((await run('status', 'price', 'decided')).code).toBe(0)
  await decide(run, 'a', 'price')
  await decide(run, 'b', 'price')
  await run('add', 'c', '--title', 'c', '--why', 'Why c', '--parent', 'price')
  await run('accept', 'c', '--actor', 'you')
  await run('add', 'a1', '--title', 'a1', '--why', 'Why a1', '--parent', 'a')
  await run('accept', 'a1', '--actor', 'you')
  const out = (await run('show', 'price')).out
  expect(out).toContain('rollup: 5 cards, 2 open, 3 decided')
  expect(out).toContain('#a --refines--> #price\n    rollup: 2 cards, 1 open, 1 decided')
  expect(out).not.toContain('#b --refines--> #price\n    rollup')
  expect((await run('show', 'c')).out).not.toContain('rollup:')
})

test('a proposed card prints no rollup', async () => {
  const run = await open()
  expect((await run('show', 'price')).out).not.toContain('rollup:')
})

test('find lists the open cards of a subtree, the card first, and refuses an id that is not in the map', async () => {
  const run = await open()
  await run('accept', 'price', '--actor', 'you')
  await run('add', 'c', '--title', 'Child', '--why', 'Why c', '--parent', 'price')
  await run('accept', 'c', '--actor', 'you')
  expect((await run('find', 'price')).out).toBe('#price  open  We charge per seat\n#c  open  Child\n')
  expect((await run('find')).out).toContain('#price  open')
  expect((await run('find')).out).not.toContain('#what')
  const refused = await run('find', 'nothing')
  expect(refused.code).toBe(1)
  expect(refused.err).toContain('no card #nothing')
})
