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
